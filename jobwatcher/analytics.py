"""The numbers behind the Analytics screen: what your matches look like, what you did with them,
and how the runs and job boards are doing. Everything is counted from files already on your
computer; nothing here asks a website for anything."""
from __future__ import annotations

from .base import *  # noqa: F401,F403
from .ranking import WANTED, same_job_groups

ADDED_BY_SEARCH, ADDED_BY_LIST = "Found by search", "From open company lists"
QUALITY = [("Strong", 7.0), ("Good", 4.5), ("Fair", 1.5), ("Weak", float("-inf"))]
RESULTS = {"OK": "Read", "RETRY": "Paused, read next run", "NO JOBS READ": "Careers page unreadable",
           "NOT FOUND": "No board found", "SAME BOARD": "Same board as another", "MANUAL": "You check it yourself",
           "ERROR": "Error", "PENDING": "Waiting to be found"}


def quality(score):
    """Strong, Good, Fair or Weak, from a Match score (the same cut-offs as the Jobs screen)."""
    return next(name for name, low in QUALITY if (score if score is not None else -99) >= low)


def _local_day(stamp):
    t = parse_date(stamp)
    return t.astimezone().date().isoformat() if t else None


def _days(now, count):
    today = now.astimezone().date()
    return [(today - dt.timedelta(days=i)).isoformat() for i in range(count - 1, -1, -1)]


def _bars(counter, order=None, limit=None):
    keys = order if order is not None else [k for k, _ in counter.most_common()]
    out = [{"label": k, "value": counter.get(k, 0)} for k in keys if order is not None or counter.get(k)]
    return out[:limit] if limit else out


def build(jobs, ranks, opens, postings_days, runs, companies, rows, now=None, days=30):
    """jobs: tracked jobs {key: job}. ranks: {key: {score, ...}}. opens: [(key, at)] from the
    open log. postings_days: {local day: postings first seen}. runs: newest first, from the
    runs table. companies: state["companies"]. rows: your company list."""
    now = now or dt.datetime.now(dt.timezone.utc)
    span = _days(now, days)
    score = lambda k: (ranks.get(k) or {}).get("score")  # noqa: E731
    good = lambda k: quality(score(k)) in ("Strong", "Good")  # noqa: E731
    # The same job posted several times counts once, as on the Jobs screen.
    repeats = {k for k, (first, _) in same_job_groups(jobs.values(), ranks).items() if first != k}
    jobs = {k: j for k, j in jobs.items() if k not in repeats}
    open_jobs = {k: j for k, j in jobs.items() if j.get("open")}

    # Matches a day, and how many of them were good
    per_day, good_day = Counter(), Counter()
    for k, j in jobs.items():
        d = _local_day(j.get("found"))
        if d in span:
            per_day[d] += 1
            good_day[d] += good(k)
    opened_day = Counter(_local_day(at) for _, at in opens)
    opened_keys = {k for k, _ in opens}

    # What your open matches look like
    q = Counter(quality(score(k)) for k in open_jobs)
    region, region_good = Counter(), Counter()
    level, company, company_good = Counter(), Counter(), Counter()
    source, source_good = Counter(), Counter()
    origin = {r["company"]: r.get("region") for r in rows}
    for k, j in open_jobs.items():
        g = good(k)
        place = j.get("region") if j.get("region") and j.get("region") != "Nominated" else "Other places"
        region[place] += 1
        region_good[place] += g
        level[j.get("level") or "Unlabelled"] += 1
        company[j.get("company") or ""] += 1
        company_good[j.get("company") or ""] += g
        where = origin.get(j.get("company"))
        kind = "Web search" if where == ADDED_BY_SEARCH else "Open company list" if where == ADDED_BY_LIST else "Your list"
        source[kind] += 1
        source_good[kind] += g
    top = sorted(company, key=lambda c: (-company_good[c], -company[c], c))[:10]

    # What you did with them
    status = Counter(j.get("status") or "New" for j in jobs.values())
    applied = sum(status[s] for s in WANTED)
    funnel = [{"label": "Matches", "value": len(jobs)},
              {"label": "Opened", "value": sum(1 for k in jobs if k in opened_keys)},
              {"label": "Applied", "value": applied},
              {"label": "Interviewing", "value": status["Interviewing"] + status["Offer"]},
              {"label": "Offer", "value": status["Offer"]}]

    # Runs, newest last
    run_bars = []
    for r in reversed(runs[:20]):
        s = r.get("summary") or {}
        if r.get("status") != "finished" or s.get("offline"):
            continue
        run_bars.append({"at": r.get("started"), "label": r.get("label") or "", "minutes": s.get("minutes") or 0,
                         "new_postings": s.get("new_postings") or 0, "new_matches": len(s.get("new_matches") or []),
                         "boards_read": s.get("boards_read") or 0, "paused": s.get("boards_paused") or 0,
                         "requests": s.get("requests") or 0, "companies_added": len(s.get("companies_added") or [])})

    watched = {r["company"] for r in rows if (r.get("enabled") or "yes").lower() not in ("no", "n", "false", "0")}
    results = Counter(RESULTS.get((companies.get(c) or {}).get("result"), "Not read yet") for c in watched)

    return {
        "days": span,
        "totals": {"open_matches": len(open_jobs), "good": sum(1 for k in open_jobs if good(k)),
                   "opened": sum(opened_day[d] for d in span), "applied": applied, "watched": len(watched)},
        "matches_by_day": [{"day": d, "value": per_day[d], "good": good_day[d]} for d in span],
        "opened_by_day": [{"day": d, "value": opened_day[d]} for d in span],
        "postings_by_day": [{"day": d, "value": postings_days.get(d, 0)} for d in span],
        "quality": _bars(q, [name for name, _ in QUALITY]),
        "regions": [{**b, "good": region_good[b["label"]]} for b in _bars(region)],
        "levels": _bars(level, ["Mid", "Unlabelled", "Senior/Lead"]),
        "companies": [{"label": c, "value": company[c], "good": company_good[c]} for c in top],
        "sources": [{**b, "good": source_good[b["label"]]} for b in _bars(source, ["Your list", "Web search", "Open company list"])],
        "funnel": funnel,
        "runs": run_bars,
        "results": _bars(results),
    }


def postings_by_day(db, now=None, days=30):
    """Postings first seen each day, from postings.db."""
    now = now or dt.datetime.now(dt.timezone.utc)
    since = (now - dt.timedelta(days=days + 1)).isoformat()
    out = Counter()
    for (first,) in db.execute("SELECT first_seen FROM postings WHERE first_seen >= ?", (since,)):
        d = _local_day(first)
        if d:
            out[d] += 1
    return out
