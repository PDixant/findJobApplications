"""Open company lists: thousands of companies' job boards, from a public list kept on GitHub
(jayraj0975/public-ats-job-feeds, checked live by its author). Most of those companies hire
nowhere near you, so each run reads a batch of boards once and keeps a company only when it has
an open job with one of your titles in one of your regions. The rest are looked at again after
a couple of months. Kept companies are added to your company list like ones found by search.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

from .base import *  # noqa: F401,F403
from .boards import *  # noqa: F401,F403
from .discovery import merge_found_boards

LIST_URL = "https://raw.githubusercontent.com/jayraj0975/public-ats-job-feeds/main/data/seed_slugs.json"
LIST_FILE = "open_company_list.json"
REFRESH_LIST = dt.timedelta(days=7)
# The boards in the list that Pathfinder can read. Workable is left out: it allows the fewest
# requests, and your own companies on it need that allowance.
READABLE = ("greenhouse", "ashby", "lever", "bamboohr", "breezy")


def download_list():
    """The list from GitHub, which serves it as plain text (so the JSON-only reader would refuse it)."""
    from .website import get_page  # website.py imports the job boards, which this module imports too
    try:
        got = get_page(LIST_URL, accept="application/json,text/plain;q=0.9,*/*;q=0.5", max_bytes=20_000_000)
        return json.loads(got[1]) if got else None
    except (ValueError, RateLimited, requests.RequestException) as exc:
        log.info("Open company list: download failed (%s).", exc.__class__.__name__)
        return None


def load_list(state, now):
    """[(provider, slug)] from the open list, downloaded once a week and kept in the folder."""
    path = BASE / LIST_FILE
    st = state.setdefault("explore", {})
    fetched = parse_date(st.get("list_downloaded"))
    data = None
    if not path.exists() or not fetched or now - fetched > REFRESH_LIST:
        data = download_list()
        if isinstance(data, dict) and isinstance(data.get("boards"), dict):
            tmp = path.with_name(path.stem + ".saving.json")
            tmp.write_text(json.dumps(data), encoding="utf-8")
            replace_file(tmp, path)
            st["list_downloaded"] = now.isoformat()
        else:
            data = None
    if data is None and path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            data = None
    boards = (data or {}).get("boards") or {}
    by_provider = {p: [s for s in boards.get(p) or [] if isinstance(s, str) and s.strip()] for p in READABLE}
    # Interleave the providers so one batch spreads its requests over several sites at once.
    out, longest = [], max((len(v) for v in by_provider.values()), default=0)
    for i in range(longest):
        for p in READABLE:
            if i < len(by_provider[p]):
                out.append((p, by_provider[p][i].strip()))
    return out


# Boards a job system keeps for demos and tests, not a real company: "blankexampleinstance", "acme-sandbox".
TEST_BOARD = re.compile(r"example|sandbox|dummy|staging|^(demo|test)([-_]|$)|[-_](demo|test)$", re.I)


def worth_keeping(rules, jobs):
    """True when the board has an open job with one of your titles in one of your regions."""
    for j in jobs:
        if rules.title_ok(j.get("title", "")) and rules.region_for(j.get("locations") or []):
            return True
    return False


def explore(cfg, state, rows, rules, now):
    """Check the next batch of boards from the open list. Returns True if the company list changed."""
    ex = cfg["explore"]
    per_run = int(ex.get("boards_per_run", 0))
    if not ex.get("enabled") or per_run <= 0:
        return False
    st = state.setdefault("explore", {})
    checked = st.setdefault("checked", {})
    boards = load_list(state, now)
    if not boards:
        log.info("Open company list: couldn't download it; trying again next run.")
        return False
    watched = {board_key(r.get("board"), r.get("slug")) for r in rows if r.get("slug")}
    watched |= {board_key(c["provider"], c["slug"]) for c in state.get("resolved", {}).values()}
    again = dt.timedelta(days=int(ex.get("recheck_days", 60)))
    todo = []
    for provider, slug in boards:
        k = f"{provider}:{slug.lower()}"
        last = checked.get(k)
        if board_key(provider, slug) in watched or TEST_BOARD.search(slug):
            continue
        if last and now - dt.datetime.fromisoformat(last).replace(tzinfo=dt.timezone.utc) < again:
            continue
        todo.append((provider, slug))
        if len(todo) >= per_run:
            break
    if not todo:
        st["done_at"] = now.isoformat()
        return False
    paused = set()

    def read(board):
        provider, slug = board
        if provider in paused or CANCEL.is_set():
            return board, None, "skipped"
        try:
            res = FETCHERS[provider](slug, None, False)
        except RateLimited:
            paused.add(provider)
            return board, None, "skipped"
        except Exception:
            return board, None, "failed"
        return board, res, "read"

    log.info("Open company list: checking %d of %d boards for jobs in your places...", len(todo), len(boards))
    found, read_count, today = [], 0, now.astimezone().date().isoformat()
    started = last_note = time.monotonic()
    with ThreadPoolExecutor(max_workers=max(1, int(cfg.get("parallel_requests", 8)))) as pool:
        for done, ((provider, slug), res, outcome) in enumerate(pool.map(read, todo), 1):
            if done % 10 == 0 or done == len(todo):
                emit("step_progress", name="explore", done=done, total=len(todo))
            if time.monotonic() - last_note >= 30:
                last_note = time.monotonic()
                log.info("  ...%d of %d boards checked, %d with jobs for you (%.1f min)", done, len(todo),
                         len(found), (last_note - started) / 60)
            if outcome == "skipped":
                continue  # asked to slow down, or the run was stopped: tried next run
            checked[f"{provider}:{slug.lower()}"] = today
            read_count += 1
            if res and worth_keeping(rules, res.get("jobs") or []):
                found.append((provider, res["slug"], "", ""))
    added, updated = merge_found_boards(state, rows, found, today, mode=cfg["search"]["new_companies"],
                                        region="From open company lists", how="open company list")
    st["last_run"] = now.isoformat()
    st["kept"] = int(st.get("kept", 0)) + len(added) + len(updated)
    st["total"] = len(boards)
    history = st.setdefault("history", [])
    history.append({"at": now.isoformat(), "checked": read_count, "added": len(added) + len(updated)})
    del history[:-30]
    log.info("Open company list: read %d boards, %d with jobs for you added%s.", read_count,
             len(added) + len(updated), f" ({', '.join(sorted(paused))} asked to slow down)" if paused else "")
    for r in added:
        log.info("  ADDED  %s (%s: %s)", r["company"], r["board"], r["slug"])
    return bool(added or updated)


def progress(state, cfg):
    """How far through the open list you are, for the Companies screen."""
    st = state.get("explore", {})
    checked = st.get("checked", {})
    return {"enabled": bool(cfg["explore"].get("enabled")), "per_run": int(cfg["explore"].get("boards_per_run", 0)),
            "checked": len(checked), "total": int(st.get("total", 0)), "kept": int(st.get("kept", 0)),
            "last_run": st.get("last_run"), "history": st.get("history", [])[-10:]}


__all__ = [n for n in list(globals()) if not n.startswith("__")]
