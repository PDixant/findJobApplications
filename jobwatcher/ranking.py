"""How well each match fits you, so the best ones come first.

A score from plain rules (the title, the level, the years asked, the words in the description,
the place), plus what your own choices teach it: jobs like the ones you applied to move up, jobs
like the ones you skipped move down. No AI and no requests: it reads saved descriptions.
Every point comes with a reason, so the score can be checked and tuned."""
from __future__ import annotations

from .base import *  # noqa: F401,F403
from .signals import norm_title

# Statuses that mean you wanted the job, and the one that means you didn't.
WANTED = {"Applied", "Interviewing", "Offer", "Rejected"}
NOT_WANTED = {"Skipped"}
OPENED = 0.5  # opening a posting you haven't marked: half an application's worth of interest

# A recruiting agency posting for an unnamed client, by its name or by its wording.
AGENCY_NAME = re.compile(r"\b(staffing|recruit(ing|ment|ers)?|talent (solutions|partners|group)|search partners|"
                         r"head ?hunt\w*|placements?|manpower|workforce solutions|jobgether|jobot|crossover|toptal)\b", re.I)
AGENCY_TEXT = re.compile(r"on behalf of (our|a|one of our) clients?|our client,? (is|a|an|seeks|has)|"
                         r"for (one of )?our clients?\b|we are (a|an) (staffing|recruiting|recruitment) (firm|agency|company)",
                         re.I)

# Title words too common to say anything about a job.
PLAIN_WORDS = {"software", "engineer", "engineering", "developer", "development", "senior", "sr", "lead", "the",
               "and", "for", "of", "with", "in", "at", "to", "i", "ii", "iii", "iv", "level", "remote", "hybrid",
               "new", "team", "a", "an", "or", "on", "us", "usa", "canada", "staff"}

POINTS = {"good_title": 3.0, "poor_title": -3.0, "senior": -3.0, "mid": 0.5, "years_ok": 1.0, "years_close": -0.5,
          "years_over": -2.0, "words_each": 0.75, "words_most": 3.0, "region_best": 3.0, "agency": -2.0,
          "pay": 0.5, "stale": -0.5, "learned_most": 2.5}


class Ranker:
    def __init__(self, cfg):
        rk = cfg.get("ranking") or {}
        self.on = rk.get("enabled", True)
        self.prefer = compile_terms(rk.get("prefer_words") or [])
        self.good_title = compile_terms(rk.get("good_title_words") or [])
        self.poor_title = compile_terms(rk.get("poor_title_words") or [])
        self.senior_lower = (rk.get("senior") or "lower") == "lower"
        self.learn = rk.get("learn_from_choices", True)
        self.my_years = float(cfg.get("years_experience") or 0)
        self.years_over = float(cfg.get("years_over_ok") or 0)
        names = [r["name"] for r in cfg.get("regions") or []]
        # The first region is your favourite: it gets the most, the last gets none.
        step = POINTS["region_best"] / max(1, len(names) - 1)
        self.region_points = {n: round(POINTS["region_best"] - i * step, 2) for i, n in enumerate(names)}
        # What the description is checked for: when this changes, saved readings are read again.
        self.signature = "|".join(t for t, _ in self.prefer)

    # ------------------------------------------------------------------ the description
    def read_text(self, text):
        """What the score needs from a description, kept with the other signals."""
        text = text or ""
        return {"words": all_matches(self.prefer, text), "agency_text": bool(AGENCY_TEXT.search(text))}

    # ------------------------------------------------------------------ learning
    def tokens(self, job, words):
        """What a job is: its company, its title words and the skills it mentions. Place and level
        have their own rules, so your choices don't teach those."""
        out = {f"company:{(job.get('company') or '').lower()}"}
        out |= {f"title:{w}" for w in norm_title(job.get("title")).split() if w not in PLAIN_WORDS and len(w) > 1}
        out |= {f"word:{w.lower()}" for w in words}
        return out

    def learned(self, jobs, words_of, opened=()):
        """Weights from your choices: a feature shared by jobs you applied to gains, one shared
        by jobs you skipped loses. Opening a posting you haven't marked counts a little, as
        interest. A feature needs two choices' worth before it counts."""
        if not self.learn:
            return {}
        yes, no = Counter(), Counter()
        for j in jobs:
            status = j.get("status") or "New"
            weight = 1.0 if status in WANTED or status in NOT_WANTED else OPENED if j.get("key") in opened else 0
            if weight:
                bucket = no if status in NOT_WANTED else yes
                for t in self.tokens(j, words_of(j)):
                    bucket[t] += weight
        weights = {}
        for t in set(yes) | set(no):
            a, s = yes[t], no[t]
            if a + s >= 2:
                weights[t] = 1.5 * (a - s) / (a + s + 2)
        return weights

    # ------------------------------------------------------------------ the score
    def score(self, job, sig, history=None, weights=None):
        """{score, reasons: [[text, points], ...]} with the biggest reasons first."""
        if not self.on:
            return None
        title = job.get("title") or ""
        reasons = []
        add = lambda text, pts: reasons.append([text, round(pts, 1)]) if pts else None  # noqa: E731
        good = next((t for t, p in self.good_title if p.search(title)), "")
        poor = next((t for t, p in self.poor_title if p.search(title)), "")
        if good:
            add(f"{good} in the title", POINTS["good_title"])
        if poor:
            add(f"{poor} in the title", POINTS["poor_title"])
        level = job.get("level") or ""
        if level == "Senior/Lead" and self.senior_lower:
            add("Senior or Lead role", POINTS["senior"])
        elif level == "Mid":
            add("Mid-level role", POINTS["mid"])
        years = sig.get("years")
        if years and self.my_years:
            if years <= self.my_years:
                add(f"asks {years}+ years", POINTS["years_ok"])
            elif years <= self.my_years + self.years_over:
                add(f"asks {years}+ years", POINTS["years_close"])
            else:
                add(f"asks {years}+ years", POINTS["years_over"])
        words = (sig.get("rank") or {}).get("words") or []
        if words:
            shown = ", ".join(words[:3]) + (f" and {len(words) - 3} more" if len(words) > 3 else "")
            add(f"mentions {shown}", min(POINTS["words_most"], POINTS["words_each"] * len(words)))
        region = job.get("region") or ""
        if self.region_points.get(region):
            add(f"in {region}", self.region_points[region])
        if AGENCY_NAME.search(job.get("company") or "") or (sig.get("rank") or {}).get("agency_text"):
            add("posted by a recruiting agency", POINTS["agency"])
        if sig.get("pay"):
            add("pay range listed", POINTS["pay"])
        if history and (history.get("reposted") or history.get("long_open")):
            add("reposted or open a long time", POINTS["stale"])
        if weights:
            hits = sorted(((weights[t], t) for t in self.tokens(job, words) if t in weights), key=lambda x: -abs(x[0]))
            total = max(-POINTS["learned_most"], min(POINTS["learned_most"], sum(w for w, _ in hits)))
            if abs(total) >= 0.2:
                top = [t.split(":", 1)[1] for w, t in hits[:2] if (w > 0) == (total > 0)]
                like = "applied to" if total > 0 else "skipped"
                add(f"like jobs you {like}" + (f" ({', '.join(top)})" if top else ""), total)
        reasons.sort(key=lambda r: -abs(r[1]))
        return {"score": round(sum(r[1] for r in reasons), 1), "reasons": reasons}


def same_job_groups(jobs, ranks):
    """Open postings of the same job (same company, same title) in one group. Returns
    {key: (first key, copies)}: the first is the one you acted on, or the best scored, or the newest."""
    groups = defaultdict(list)
    for j in jobs:
        if j.get("open"):
            groups[((j.get("company") or "").lower(), norm_title(j.get("title")))].append(j)
    out = {}
    for group in groups.values():
        if len(group) < 2:
            continue
        group.sort(key=lambda j: ((j.get("status") or "New") != "New",
                                  (ranks.get(j["key"]) or {}).get("score", 0), j.get("found") or ""), reverse=True)
        first = group[0]["key"]
        for j in group:
            out[j["key"]] = (first, len(group) - 1)
    return out
