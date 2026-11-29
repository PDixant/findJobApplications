"""Job feeds that list many companies' jobs at once: Adzuna (with your own free key), Jobicy,
We Work Remotely and Hacker News "Who is hiring?". Every posting keeps the feed's own link,
so the feed is credited and you open the job there. Your filters decide what becomes a match,
exactly as for the job boards.
"""
from __future__ import annotations

import xml.etree.ElementTree as ET

from .base import *  # noqa: F401,F403

NAMES = {"adzuna": "Adzuna", "jobicy": "Jobicy", "weworkremotely": "We Work Remotely",
         "hackernews": "Hacker News"}
ADZUNA = "https://api.adzuna.com/v1/api/jobs/{country}/search/1"
JOBICY = "https://jobicy.com/api/jobs"
WWR_FEEDS = ("remote-full-stack-programming-jobs", "remote-front-end-programming-jobs",
             "remote-back-end-programming-jobs")
HN_SEARCH = "https://hn.algolia.com/api/v1/search_by_date"
HN_ITEM = "https://hn.algolia.com/api/v1/items/{id}"
# How often each feed is worth asking: Jobicy asks for at most one pass an hour; We Work
# Remotely and the monthly Hacker News thread change slowly.
EVERY = {"jobicy": dt.timedelta(hours=1), "weworkremotely": dt.timedelta(hours=3),
         "hackernews": dt.timedelta(hours=20), "adzuna": dt.timedelta(0)}
CLOSE_AFTER = dt.timedelta(days=14)  # a feed posting not seen for this long counts as closed


def _job(feed, jid, company, title, locations, url, posted, text):
    return {"key": f"{feed}:{jid}", "company": " ".join(str(company or "").split()) or NAMES[feed],
            "title": " ".join(str(title or "").split()), "locations": [l for l in locations if l],
            "url": url, "posted": posted, "text": text}


def adzuna(fc, titles, max_age, state):
    """Adzuna's search, one search per title and country, a few titles per run in turn so
    every title gets its go. Needs ADZUNA_APP_ID and ADZUNA_APP_KEY (free at developer.adzuna.com)."""
    app_id = os.environ.get("ADZUNA_APP_ID", "").strip()
    app_key = os.environ.get("ADZUNA_APP_KEY", "").strip()
    if not (app_id and app_key):
        return None, "add your Adzuna keys under Settings, Keys"
    countries = [c.strip().lower() for c in fc.get("adzuna_countries") or [] if c.strip()]
    titles = [t for t in titles if t.strip()]
    if not countries or not titles:
        return None, "no titles or countries to search"
    pairs = [(c, t) for t in titles for c in countries]
    start = int(state.get("adzuna_next", 0)) % len(pairs)
    take = max(1, int(fc.get("adzuna_searches_per_run", 10)))
    batch = (pairs[start:] + pairs[:start])[:take]
    state["adzuna_next"] = (start + len(batch)) % len(pairs)
    days = max(1, int(max_age.total_seconds() // 86400) + 1)
    jobs = []
    for country, title in batch:
        data = get_json(ADZUNA.format(country=country), {
            "app_id": app_id, "app_key": app_key, "what_phrase": title, "max_days_old": days,
            "results_per_page": 50, "sort_by": "date"})
        if not isinstance(data, dict):
            continue
        for j in data.get("results") or []:
            where = j.get("location") or {}
            area = [a for a in where.get("area") or [] if a]
            places = [where.get("display_name")] + ([", ".join(reversed(area))] if area else [])
            jobs.append(_job("adzuna", j.get("id"), (j.get("company") or {}).get("display_name"),
                             j.get("title"), places, j.get("redirect_url"), parse_date(j.get("created")),
                             html_to_text(j.get("description") or "")))
    return jobs, f"{len(batch)} searches"


def jobicy(fc, max_age):
    """Jobicy's remote jobs for the places you set (it publishes with a three-hour delay)."""
    jobs, cursor, oldest = [], None, None
    since = dt.datetime.now(dt.timezone.utc) - max_age
    for _ in range(3):
        params = {"count": 100, "geo": fc.get("jobicy_geo") or "canada,usa"}
        if cursor:
            params["cursor"] = cursor
        data = get_json(JOBICY, params)
        if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
            break
        for j in data["jobs"]:
            posted = parse_date(j.get("pubDate"))
            oldest = posted if posted and (oldest is None or posted < oldest) else oldest
            geo = str(j.get("jobGeo") or "").strip()
            jobs.append(_job("jobicy", j.get("id"), j.get("companyName"), html_to_text(j.get("jobTitle") or ""),
                             [f"Remote - {geo}" if geo else "Remote"], j.get("url"), posted,
                             html_to_text(j.get("jobDescription") or j.get("jobExcerpt") or "")))
        cursor = data.get("nextCursor")
        if not data.get("hasMore") or not cursor or (oldest and oldest < since):
            break
    return jobs, ""


def weworkremotely(fc, max_age):
    """We Work Remotely's programming categories, from their RSS feeds."""
    from .website import get_page  # website.py imports the job boards, which import base
    jobs = []
    for name in WWR_FEEDS:
        got = get_page(f"https://weworkremotely.com/categories/{name}.rss",
                       accept="application/rss+xml,application/xml;q=0.9,*/*;q=0.5")
        if not got:
            continue
        try:
            root = ET.fromstring(got[1].encode("utf-8") if isinstance(got[1], str) else got[1])
        except ET.ParseError:
            continue
        for item in root.iter("item"):
            get = lambda tag: (item.findtext(tag) or "").strip()  # noqa: E731
            company, _, title = get("title").partition(": ")
            if not title:
                company, title = "", company
            where = ", ".join(x for x in (get("region"), get("state"), get("country")) if x)
            link = get("link") or get("guid")
            jobs.append(_job("weworkremotely", link.rstrip("/").rsplit("/", 1)[-1], company, title,
                             [f"Remote - {where}" if where else "Remote"], link, parse_date(get("pubDate")),
                             html_to_text(get("description"))))
    return jobs, ""


def _hn_first_line(html):
    first = re.split(r"<p>|\n", html or "", maxsplit=1)[0]
    return " ".join(html_to_text(first).split())


def hackernews(fc, max_age):
    """This month's Hacker News "Ask HN: Who is hiring?" thread. Each top-level comment is one
    company's post; its first line usually reads Company | Role | Place | ..."""
    found = get_json(HN_SEARCH, {"tags": "story,author_whoishiring", "hitsPerPage": 5})
    story = next((h for h in (found or {}).get("hits") or []
                  if str(h.get("title", "")).lower().startswith("ask hn: who is hiring")), None)
    if not story:
        return [], "no thread found"
    started = parse_date(story.get("created_at"))
    if started and dt.datetime.now(dt.timezone.utc) - started > dt.timedelta(days=40):
        return [], "this month's thread isn't up yet"
    thread = get_json(HN_ITEM.format(id=story["objectID"]))
    jobs = []
    for c in (thread or {}).get("children") or []:
        if not c.get("text") or not c.get("author"):
            continue  # deleted or flagged
        line = _hn_first_line(c["text"])
        if not line:
            continue
        parts = [p.strip() for p in line.split("|") if p.strip()]
        jobs.append(_job("hackernews", c.get("id"), parts[0][:80] if parts else "", line[:200],
                         [" | ".join(parts[1:])[:200] or line[:200]],
                         f"https://news.ycombinator.com/item?id={c.get('id')}", parse_date(c.get("created_at")),
                         html_to_text(c["text"])))
    return jobs, story.get("title", "")


READERS = {"jobicy": jobicy, "weworkremotely": weworkremotely, "hackernews": hackernews}


def read_feeds(cfg, state, store, now):
    """Read every feed that's turned on and due, and save its postings. Returns {feed: count}."""
    fc = cfg["feeds"]
    seen = state.setdefault("feeds", {})
    max_age = dt.timedelta(hours=float(cfg.get("max_posted_age_hours", 24)))
    counts = {}
    for feed in ("adzuna", "jobicy", "weworkremotely", "hackernews"):
        if not fc.get(feed) or CANCEL.is_set():
            continue
        mine = seen.setdefault(feed, {})
        last = parse_date(mine.get("read"))
        if last and now - last < EVERY[feed]:
            continue
        try:
            if feed == "adzuna":
                jobs, note = adzuna(fc, cfg.get("titles_include") or [], max_age, mine)
            else:
                jobs, note = READERS[feed](fc, max_age)
        except RateLimited:
            log.info("%s asked to slow down; read again next run.", NAMES[feed])
            continue
        except Exception as exc:  # one feed failing never stops a run
            log.warning("%s could not be read: %s", NAMES[feed], exc)
            mine["error"] = str(exc)[:200]
            continue
        if jobs is None:
            mine["skipped"] = note
            continue
        by_company = {}
        for j in jobs:
            if j["title"] and j["url"]:
                by_company.setdefault(j["company"], []).append(j)
        new = 0
        for company, posts in by_company.items():
            new += store.save_board(f"{feed}:{norm_name(company) or 'unknown'}", company, feed, posts, now,
                                    complete=False, first_time=False)
        store.close_unseen(feed, now - CLOSE_AFTER, now)
        mine.update(read=now.isoformat(), postings=len(jobs), new=new, note=note)
        mine.pop("error", None)
        mine.pop("skipped", None)
        counts[feed] = len(jobs)
        log.info("%s: %d postings (%d new)%s", NAMES[feed], len(jobs), new, f", {note}" if note else "")
    return counts


__all__ = [n for n in list(globals()) if not n.startswith("__")]
