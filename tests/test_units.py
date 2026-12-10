"""Unit checks for link recognition, search queries, company matching, page parsing and settings."""
import datetime as dt
import json
import os
from collections import Counter
from pathlib import Path

import pytest

import jobwatcher as jw
from jobwatcher import discovery

def test_board_from_url():
    cases = {
        "https://jobs.ashbyhq.com/ramp/1234-abcd": ("ashby", "ramp"),
        "https://jobs.ashbyhq.com/Rose%20Rocket/abc/application": ("ashby", "Rose Rocket"),
        "https://boards.greenhouse.io/stripe/jobs/123": ("greenhouse", "stripe"),
        "https://job-boards.greenhouse.io/figma/jobs/555?gh_src=x": ("greenhouse", "figma"),
        "https://boards.greenhouse.io/embed/job_app?for=acme&token=1": ("greenhouse", "acme"),
        "https://boards.greenhouse.io/embed/job_board/js?for=wealthsimple": ("greenhouse", "wealthsimple"),
        "https://boards-api.greenhouse.io/v1/boards/acme/jobs": ("greenhouse", "acme"),
        "https://jobs.lever.co/clio/uuid-1": ("lever", "clio"),
        "https://jobs.eu.lever.co/acme/uuid": ("lever", "acme"),
        "https://api.lever.co/v0/postings/acme?mode=json": ("lever", "acme"),
        "https://apply.workable.com/acme/j/ABC123/": ("workable", "acme"),
        "https://apply.workable.com/api/v1/widget/accounts/acme": ("workable", "acme"),
        "https://jobs.smartrecruiters.com/Visa/7438-software-engineer": ("smartrecruiters", "Visa"),
        "https://acme.wd5.myworkdayjobs.com/en-US/External/job/Toronto/SWE_R1": ("workday", "https://acme.wd5.myworkdayjobs.com/External"),
        "https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Careers/jobs": ("workday", "https://acme.wd1.myworkdayjobs.com/Careers"),
        "//boards.greenhouse.io/acme": ("greenhouse", "acme"),
        "https:\\/\\/jobs.lever.co\\/acme": ("lever", "acme"),
        "https://jobs.gem.com/nominal/37c9854b": ("gem", "nominal"),
        "https://api.gem.com/job_board/v0/nominal/job_posts/": ("gem", "nominal"),
        "https://soundstripe.bamboohr.com/careers/168": ("bamboohr", "soundstripe"),
        "https://rhynocare.breezy.hr/p/5a3b663b95ce-cook": ("breezy", "rhynocare"),
        "https://ats.rippling.com/swag/jobs/84d388b6": ("rippling", "swag"),
        "https://ats.rippling.com/de-DE/swag/jobs": ("rippling", "swag"),
        "https://api.rippling.com/platform/api/ats/v1/board/swag/jobs": ("rippling", "swag"),
    }
    for url, want in cases.items():
        assert jw.board_from_url(url) == want, (url, jw.board_from_url(url))
    for url in ["https://www.greenhouse.io/careers", "https://jobs.ashbyhq.com/", "https://boards.greenhouse.io/embed/job_app",
                "https://www.workable.com/assets/embed.js", "https://linkedin.com/jobs/view/1", "",
                "https://myworkdayjobs.com/x", "https://jobs.lever.co/", "https://www.bamboohr.com/pricing",
                "https://app.breezy.hr/signin", "https://www.rippling.com/recruiting", "https://www.gem.com/ats"]:
        assert jw.board_from_url(url) is None, url

def test_board_key_and_query():
    assert jw.board_key("ashby", "Ramp") == jw.board_key("ashby", "ramp")
    assert jw.board_key("workday", "https://acme.wd5.myworkdayjobs.com/External") == jw.board_key("workday", "acme/wd5/External")
    q = jw.build_query("jobs.ashbyhq.com", ["Software Engineer", "Web Developer"], ["Toronto", "Canada"], ["India", "New Grad"])
    assert q == 'site:jobs.ashbyhq.com (intitle:"Software Engineer" OR intitle:"Web Developer") ("Toronto" OR "Canada") -India -"New Grad"', q

def test_company_names():
    assert jw.company_name_for("greenhouse", "wealthsimple", "Job Application for Senior Software Engineer at Wealthsimple") == "Wealthsimple"
    assert jw.company_name_for("lever", "clio", "Clio - Software Developer") == "Clio"
    assert jw.company_name_for("ashby", "rose-rocket", "Software Engineer @ Rose Rocket") == "Rose Rocket"
    # title that doesn't agree with the slug falls back to the slug
    assert jw.company_name_for("greenhouse", "acme", "Job Application for Dev at Something Else") == "Acme"
    assert jw.company_name_for("workday", "https://bigco.wd5.myworkdayjobs.com/External", "x") == "Bigco"

def test_merge():
    rows = [
        {"company": "Ramp", "board": "ashby", "slug": "ramp", "status": "ok", "region": "Toronto / GTA"},
        {"company": "Clio", "board": "auto", "slug": "", "status": "not_found", "region": "Vancouver / BC"},
        {"company": "Shopify", "board": "other", "careers_url": "https://shopify.com/careers", "region": "Toronto / GTA"},
        {"company": "Stripe", "board": "greenhouse", "slug": "stripe", "status": "ok"},
    ]
    state = {"resolved": {"Benchling": {"provider": "greenhouse", "slug": "benchling"}}, "companies": {"Clio": {"result": "NOT FOUND"}}}
    found = [("ashby", "Ramp", "x", "u"), ("lever", "clio", "Clio - SWE", "u"), ("greenhouse", "benchling", "", "u"),
             ("greenhouse", "newco", "Job Application for SWE at NewCo", "u"), ("lever", "stripe", "Stripe - SWE", "u"),
             ("ashby", "newco", "Dev @ NewCo", "u")]
    added, updated = jw.merge_found_boards(state, rows, found, "2026-11-21")
    assert [r["company"] for r in updated] == ["Clio"] and rows[1]["board"] == "lever" and rows[1]["status"] == ""
    assert "Clio" not in state["companies"]
    names = [r["company"] for r in added]
    assert names == ["NewCo"], names  # same company on a second board is not added twice
    assert all(r["region"] == "Found by search" and r["enabled"] == "yes" for r in added)
    # stripe already has a working greenhouse board: untouched
    assert rows[3]["board"] == "greenhouse"
    # second time: nothing new
    a2, u2 = jw.merge_found_boards(state, rows, found, "2026-11-21")
    assert not a2 and not u2
    # review mode
    a3, _ = jw.merge_found_boards(state, rows, [("lever", "zeta", "", "u")], "d", mode="review")
    assert a3[0]["enabled"] == "no"

def test_posted_from():
    d = jw.posted_from("2026-01-05")
    assert d == dt.datetime(2026, 1, 5, 23, 59, tzinfo=dt.timezone.utc)
    assert jw.posted_from("2026-01-05T10:00:00-05:00").astimezone(dt.timezone.utc).hour == 15
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    assert jw.posted_from(today) <= dt.datetime.now(dt.timezone.utc)

JSONLD_PAGE = """<html><head><script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"X"},
{"@type":"JobPosting","title":"Senior Software Engineer, Frontend","datePosted":"2026-11-20T14:00:00Z",
"validThrough":"2099-01-01","description":"&lt;p&gt;We use React and TypeScript&lt;/p&gt;",
"jobLocation":[{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Toronto","addressRegion":"ON","addressCountry":"CA"}}],
"hiringOrganization":{"name":"X"}}]}
</script></head><body><a href="/careers/jobs/123-software-engineer">Software Engineer</a></body></html>"""

MICRO_PAGE = """<html><body><div itemscope itemtype="http://schema.org/JobPosting">
<h1 itemprop="title">Full Stack Developer</h1><meta itemprop="datePosted" content="2026-11-21">
<div itemprop="jobLocation" itemscope itemtype="http://schema.org/Place"><span itemprop="addressLocality">Vancouver</span>
<span itemprop="addressRegion">BC</span><meta itemprop="addressCountry" content="CA"></div>
<div itemprop="description"><p>Node.js and <b>React</b> work</p><div>nested</div></div></div></body></html>"""

def test_jobs_on_page():
    jobs = jw.jobs_on_page(jw.parse_page(JSONLD_PAGE), "https://x.com/careers/jobs/1")
    assert len(jobs) == 1
    j = jobs[0]
    assert j["title"] == "Senior Software Engineer, Frontend" and j["locations"] == ["Toronto, ON, Canada"]
    assert "React and TypeScript" in j["text"] and j["posted"].day == 20
    m = jw.jobs_on_page(jw.parse_page(MICRO_PAGE), "https://y.com/jobs/2")
    assert m and m[0]["title"] == "Full Stack Developer" and m[0]["locations"] == ["Vancouver, BC, Canada"], m
    assert "React" in m[0]["text"] and "nested" in m[0]["text"]
    expired = JSONLD_PAGE.replace("2099-01-01", "2020-01-01")
    assert jw.jobs_on_page(jw.parse_page(expired), "u") == []
    remote = '<script type="application/ld+json">{"@type":"JobPosting","title":"Web Developer","jobLocationType":"TELECOMMUTE","applicantLocationRequirements":{"@type":"Country","name":"Canada"}}</script>'
    r = jw.jobs_on_page(jw.parse_page(remote), "u")
    assert r[0]["locations"] == ["Remote - Canada"]

def test_links_and_boards():
    c = "https://careers.acme.com/jobs"
    assert jw.looks_like_job_link("https://careers.acme.com/jobs/12345/software-engineer", c)
    assert jw.looks_like_job_link("https://www.acme.com/careers/job/senior-software-engineer-toronto", c)
    assert not jw.looks_like_job_link("https://careers.acme.com/jobs", c)
    assert not jw.looks_like_job_link("https://careers.acme.com/benefits", c)
    assert not jw.looks_like_job_link("https://other.com/jobs/123", c)
    assert jw.title_from_url("https://x.com/jobs/R12345/Senior-Software-Engineer") == "Senior Software Engineer"
    assert jw.title_from_url("https://x.com/job/software-engineer-ii/98765") == "software engineer ii"
    assert jw.title_from_url("https://x.com/jobs/98765") == ""
    html_ = '<iframe src="https://boards.greenhouse.io/embed/job_board?for=acme"></iframe><a href="https://boards.greenhouse.io/acme/jobs/1">x</a><a href="https://jobs.lever.co/other/1">y</a>'
    assert jw.find_boards_in_html(html_)[0] == ("greenhouse", "acme")
    assert jw.find_boards_in_html("<script>window.leverJobsOptions = {accountName: 'leverco', includeCss: true};</script> lever")[0] == ("lever", "leverco")
    assert jw.clean_url("https://a.com/jobs/1?utm_source=x&id=5#top") == "https://a.com/jobs/1?id=5"

def test_sitemap_parse():
    idx = '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://a.com/sitemap-jobs.xml</loc></sitemap><sitemap><loc>https://a.com/sitemap-blog.xml</loc></sitemap></sitemapindex>'
    e = jw.sitemap_entries(idx)
    assert e[0][0] == "index" and e[0][1].endswith("jobs.xml")
    urls = '<urlset><url><loc>https://a.com/jobs/1-software-engineer</loc><lastmod>2026-11-20</lastmod></url><url><loc>https://a.com/about</loc></url></urlset>'
    e = jw.sitemap_entries(urls)
    assert e[0] == ("url", "https://a.com/jobs/1-software-engineer", jw.parse_date("2026-11-20"))

class FakeResp:
    def __init__(self, status, data): self.status_code, self._d, self.text = status, data, json.dumps(data)
    def json(self): return self._d

class FakeSession:
    def __init__(self, resp): self.resp, self.calls = resp, []
    def post(self, url, **kw): self.calls.append(("POST", url, kw)); return self.resp
    def get(self, url, **kw): self.calls.append(("GET", url, kw)); return self.resp

def test_search_page(monkeypatch):
    if True:
        fs = FakeSession(FakeResp(200, {"organic": [{"link": "https://jobs.lever.co/a/1", "title": "A &amp; B - SWE"}]}))
        monkeypatch.setattr(discovery, "session", lambda: fs)
        out = jw.search_page("serper", "k", "q", 2, "day", "ca")
        assert out == [("https://jobs.lever.co/a/1", "A & B - SWE")]
        assert fs.calls[0][2]["json"] == {"q": "q", "num": 10, "page": 2, "tbs": "qdr:d", "gl": "ca"}
        assert fs.calls[0][2]["headers"]["X-API-KEY"] == "k"
        fs = FakeSession(FakeResp(200, {"web": {"results": [{"url": "https://jobs.ashbyhq.com/x/1", "title": "t"}]}}))
        monkeypatch.setattr(discovery, "session", lambda: fs)
        assert jw.search_page("brave", "k", "q", 1, "week")[0][0].startswith("https://jobs.ashbyhq.com")
        assert fs.calls[0][2]["params"]["freshness"] == "pw"
        fs = FakeSession(FakeResp(200, {"organic_results": [{"link": "https://boards.greenhouse.io/z/jobs/1", "title": "t"}]}))
        monkeypatch.setattr(discovery, "session", lambda: fs)
        assert jw.search_page("serpapi", "k", "q", 3, "any")[0][0].endswith("/1")
        assert fs.calls[0][2]["params"]["start"] == 20 and "tbs" not in fs.calls[0][2]["params"]
        fs = FakeSession(FakeResp(200, {"error": "Google hasn't returned any results for this query."}))
        monkeypatch.setattr(discovery, "session", lambda: fs)
        assert jw.search_page("serpapi", "k", "q", 1, "day") == []
        for code in (401, 429, 500):
            monkeypatch.setattr(discovery, "session", lambda c=code: FakeSession(FakeResp(c, {"message": "x"})))
            with pytest.raises(jw.SearchError):
                jw.search_page("serper", "k", "q", 1, "day")

def test_config_coercion():
    tomllib = jw.tomllib
    doc = tomllib.loads('''
[jobs]
titles = "React Developer"
must_mention = []
max_age_hours = "48"
tittles = ["typo"]
[search]
enabled = "no"
[places]
[[places.region]]
name = "Anywhere"
match = "Canada"
[advanced]
parallel_requests = 4
''')
    cfg, unknown = jw._from_toml(doc)
    assert cfg["titles_include"] == ["React Developer"] and cfg["require_stack_match"] is False
    assert cfg["max_posted_age_hours"] == 48 and cfg["search"]["enabled"] is False
    assert cfg["regions"] == [{"name": "Anywhere", "color": None, "match": ["Canada"]}]
    assert cfg["parallel_requests"] == 4 and unknown == ["tittles in [jobs]"]
    try:
        jw._from_toml(tomllib.loads('[jobs]\nmax_age_hours = "soon"'))
        assert False
    except jw.ConfigError as e:
        assert "max_age_hours in [jobs]" in str(e)



def test_slug_variants_and_names():
    assert jw.slug_variants("Jane (Jane App)") == ["jane", "janeapp", "jane-app"]
    assert jw.slug_variants("Rose Rocket") == ["roserocket", "rose-rocket", "Rose Rocket"]
    assert {"salesforce", "slack"} <= jw.name_keys("Slack (Salesforce)")
    assert jw.guess_region("Burnaby, BC") == "Vancouver / BC"
    assert jw.guess_region("San Francisco, CA") == "California"


def test_run_lock_is_exclusive(tmp_path):
    first, second = jw.RunLock(tmp_path / "x.lock"), jw.RunLock(tmp_path / "x.lock")
    assert first.acquire()
    assert not second.acquire()
    with pytest.raises(jw.Busy):
        with jw.RunLock(tmp_path / "x.lock"):
            pass
    first.release()
    assert second.acquire()
    second.release()


def test_events_reach_listeners():
    seen = []
    listener = jw.on_event(lambda kind, data: seen.append((kind, data)))
    try:
        jw.emit("progress", done=1, total=2)
    finally:
        jw.off_event(listener)
    jw.emit("progress", done=2, total=2)
    assert seen == [("progress", {"done": 1, "total": 2})]


def test_guesses_back_off_when_a_site_asks_to_slow_down(monkeypatch):
    calls = []

    def workable(slug, host=None, auto=False):
        calls.append(("workable", slug))
        jw.LIMITER.refused("workable.com")
        raise jw.RateLimited("workable.com asked to slow down")

    def lever(slug, host=None, auto=False):
        calls.append(("lever", slug))
        return None

    for p in jw.AUTO_ORDER:
        monkeypatch.setitem(jw.FETCHERS, p, lambda slug, host=None, auto=False: None)
    monkeypatch.setitem(jw.FETCHERS, "workable", workable)
    monkeypatch.setitem(jw.FETCHERS, "lever", lever)
    jw.LIMITER.reset()
    try:
        # Guessing: the refusal skips Workable instead of pausing the company, and later guesses
        # leave Workable alone for the rest of the run.
        assert jw.load_company("Acme Robotics", {}) is None
        assert jw.load_company("Other Co", {}) is None
        assert [c for c in calls if c[0] == "workable"] == [("workable", "acmerobotics")]
        # A company known to use Workable is still paused and retried next run.
        with pytest.raises(jw.RateLimited):
            jw.load_company("workable:realco", {})
    finally:
        jw.LIMITER.reset()


def test_where_data_lives(tmp_path):
    source = tmp_path / "src"
    source.mkdir()
    (source / "job_watcher.py").write_text("")
    assert jw.find_home(env="", source=source, frozen=False) == source  # running from the folder
    assert jw.find_home(env="", source=source, frozen=True) == jw.user_data_dir()  # the installed app
    assert jw.find_home(env="", source=tmp_path / "site-packages", frozen=False) == jw.user_data_dir()
    assert jw.find_home(env=str(tmp_path / "x"), source=source, frozen=False) == tmp_path / "x"


def test_installed_app_starts_with_the_defaults(tmp_path, monkeypatch):
    from jobwatcher.config import make_my_copies
    defaults = tmp_path / "defaults"
    defaults.mkdir()
    (defaults / "config.toml").write_text('[jobs]\nmax_age_hours = 12\n[tracker]\ncompanies_file = "companies.csv"\n')
    (defaults / "companies.csv").write_text("company\nAcme\n")
    (defaults / "about_me.example.md").write_text("me")
    monkeypatch.setattr(jw.base, "defaults_dir", lambda: defaults)
    monkeypatch.setattr(jw.config, "defaults_dir", lambda: defaults)
    home = tmp_path / "home" / "JobWatcher"
    jw.set_up_home(home)
    assert (home / "about_me.example.md").exists()
    assert make_my_copies(home) == ["config.toml", "companies.csv"]
    mine = (home / "my_settings.toml").read_text()
    assert mine.startswith("[jobs]") and 'companies_file = "my_companies.csv"' in mine
    assert (home / "my_companies.csv").read_text() == "company\nAcme\n"
    (home / "my_settings.toml").write_text('# mine\n[tracker]\ncompanies_file = "my_companies.csv"\n')
    assert make_my_copies(home) == []  # never overwrites yours
    assert (home / "my_settings.toml").read_text().startswith("# mine")


def test_an_older_folder_moves_to_your_own_files(tmp_path, monkeypatch):
    """A folder from before my_settings.toml: your edited config.toml and companies.csv become
    yours, and the old ones are set aside so nothing reads them by mistake."""
    from jobwatcher.config import make_my_copies
    monkeypatch.setattr(jw.config, "defaults_dir", lambda: tmp_path / "none")
    home = tmp_path / "AppData" / "JobWatcher"
    home.mkdir(parents=True)
    (home / "config.toml").write_text('[jobs]\nmax_age_hours = 48\n[tracker]\ncompanies_file = "companies.csv"\n')
    (home / "companies.csv").write_text("company\nMine Co\n")
    assert make_my_copies(home) == ["config.toml", "companies.csv"]
    assert "max_age_hours = 48" in (home / "my_settings.toml").read_text()
    assert (home / "my_companies.csv").read_text() == "company\nMine Co\n"
    assert (home / "config.toml.old").exists() and not (home / "config.toml").exists()


def test_a_clone_keeps_the_shared_files_untouched(tmp_path, monkeypatch):
    """In a clone of the repository, your edits move to your own files and config.toml and
    companies.csv go back to the shared versions, so git pull never clashes."""
    import subprocess as sp
    from jobwatcher.config import find_git, make_my_copies
    if not find_git():
        pytest.skip("git is not installed")
    home = tmp_path / "clone"
    home.mkdir()
    git = lambda *a: sp.run(["git", "-C", str(home), *a], check=True, capture_output=True)  # noqa: E731
    git("init", "-q")
    git("config", "user.email", "t@example.com")
    git("config", "user.name", "t")
    (home / "config.toml").write_text('[tracker]\ncompanies_file = "companies.csv"\n')
    (home / "companies.csv").write_text("company\nShared Co\n")
    git("add", ".")
    git("commit", "-qm", "shared")
    (home / "config.toml").write_text('[jobs]\nmax_age_hours = 6\n[tracker]\ncompanies_file = "companies.csv"\n')
    (home / "companies.csv").write_text("company\nShared Co\nFound Co\n")
    assert make_my_copies(home) == ["config.toml", "companies.csv"]
    assert "max_age_hours = 6" in (home / "my_settings.toml").read_text()
    assert "Found Co" in (home / "my_companies.csv").read_text()
    assert git("status", "--porcelain").stdout.decode().split() == ["??", "my_companies.csv", "??", "my_settings.toml"]

    # a settings file made by hand that still points at the shared list is moved to your own
    (home / "my_companies.csv").unlink()
    (home / "my_settings.toml").write_text('[tracker]\ncompanies_file = "companies.csv"\n')
    assert make_my_copies(home) == ["companies.csv"]
    assert 'companies_file = "my_companies.csv"' in (home / "my_settings.toml").read_text()


def test_jobwatcher_folder_command(capsys, monkeypatch):
    from jobwatcher import desktop
    monkeypatch.setattr(desktop, "open_folder", lambda path: None)
    desktop.main(["folder"])
    assert capsys.readouterr().out.strip() == str(jw.BASE)


def test_schedule_runs_owed_after_sleep_but_not_stale_ones():
    from jobwatcher.scheduler import due_slot, next_slot
    tz = dt.datetime.now().astimezone().tzinfo
    at = lambda h, m=0, day=21: dt.datetime(2026, 11, day, h, m, tzinfo=tz)  # noqa: E731
    times = ["08:00", "12:00", "16:00", "20:00"]
    assert due_slot(times, at(8, 5), at(12, 1)) == at(12)  # the 12:00 run is owed
    assert due_slot(times, at(12, 2), at(12, 30)) is None  # already done
    assert due_slot(times, at(8, 5), at(13, 40)) == at(12)  # asleep at noon: catch up once
    assert due_slot(times, None, at(12, 1)) is None  # never before your first run
    assert due_slot(times, at(20, 1, day=19), at(9, 0)) == at(8)  # away for days: one catch-up only
    assert next_slot(times, at(12, 1)) == at(16)
    assert next_slot(times, at(21, 0)) == at(8, day=22)


def test_window_icon_is_an_ico_on_windows():
    """pywebview on Windows loads the window icon with .NET's Icon class, which rejects a .png
    (and PNG-compressed small frames) and closes the app at start."""
    import struct

    from jobwatcher.desktop import window_icon

    ico = window_icon("win32")
    assert ico.suffix == ".ico" and ico.exists()
    assert window_icon("darwin").suffix == ".png" and window_icon("linux").suffix == ".png"
    data = ico.read_bytes()
    reserved, kind, count = struct.unpack("<HHH", data[:6])
    assert (reserved, kind) == (0, 1) and count > 0
    for i in range(count):
        width, _h, _c, _r, _p, _bits, size, offset = struct.unpack("<BBBBHHII", data[6 + 16 * i:22 + 16 * i])
        if width != 0:  # every size under 256px must be a plain bitmap, not PNG
            assert data[offset:offset + 8] != b"\x89PNG\r\n\x1a\n", f"{width}px frame is PNG"


def test_app_starts_without_a_terminal(monkeypatch):
    """The .exe behind the Desktop and Start menu shortcuts has no stdout or stderr. Without
    stand-ins, uvicorn's console logging setup crashed on that before anything was logged."""
    import sys

    from jobwatcher import desktop

    monkeypatch.setattr(sys, "stdout", None)
    monkeypatch.setattr(sys, "stderr", None)
    monkeypatch.setattr(sys, "platform", "linux")  # on Windows it would also redirect pytest's own stderr
    desktop.no_console_streams()
    assert sys.stdout is not None and sys.stderr is not None
    # What a terminal would have shown is kept in job_watcher_errors.log instead of lost.
    print("a problem worth reading", file=sys.stderr)
    sys.stderr.flush()
    from jobwatcher.base import BASE
    text = (BASE / "job_watcher_errors.log").read_text(encoding="utf-8")
    assert "Opened without a terminal" in text and "a problem worth reading" in text


def test_server_skips_uvicorns_console_logging():
    uvicorn = pytest.importorskip("uvicorn")  # the app's packages; CI's first pass runs without them
    from jobwatcher import desktop

    config = desktop.server_config(uvicorn, lambda scope, receive, send: None, 1)
    assert config.log_config is None


def test_a_failed_start_is_shown_not_silent(monkeypatch):
    from jobwatcher import desktop

    shown = []
    monkeypatch.setattr(desktop, "open_app", lambda argv: (_ for _ in ()).throw(RuntimeError("boom")))
    monkeypatch.setattr(desktop, "fail", lambda text: shown.append(text))
    desktop.main([])
    assert shown and "boom" in shown[0] and "job_watcher.log" in shown[0]


def _load(path, name):
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location(name, Path(__file__).resolve().parent.parent / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


STORE = (r"C:\Users\me\AppData\Local\Microsoft\WindowsApps\PythonSoftwareFoundation.Python.3.13_qbz5n2kfra8p0"
         r"\python.exe")


def test_installer_skips_microsoft_store_python():
    """The Store build keeps files written under AppData in a private copy, so the jobwatcher
    command and the Start menu shortcut it made were invisible to the rest of Windows."""
    find = _load("install/find_python.py", "find_python")
    assert not find.usable(STORE, r"C:\Program Files\WindowsApps\PythonSoftwareFoundation.Python.3.13_x64", (3, 13))
    assert find.usable(r"C:\Users\me\AppData\Local\Programs\Python\Python312\python.exe",
                       r"C:\Users\me\AppData\Local\Programs\Python\Python312", (3, 12))
    assert not find.usable("/usr/bin/python3.9", "/usr", (3, 9))


def test_installer_remakes_a_venv_from_another_python():
    inst = _load("install/install.py", "jw_install")
    store_cfg = f"home = {STORE.rsplit(chr(92), 1)[0]}\ninclude-system-site-packages = false\nversion = 3.13.14\n"
    org = r"C:\Users\me\AppData\Local\Programs\Python\Python312"
    assert inst.store_python(STORE, "")
    assert inst.venv_needs_remaking(store_cfg, org)
    assert not inst.venv_needs_remaking(f"home = {org}\nversion = 3.12.10\n", org)
    assert inst.venv_needs_remaking(f"home = {org}\n", r"C:\Python313")
    assert inst.venv_needs_remaking("version = 3.12.10\n", org)  # no home line: can't tell, so remake


def test_a_click_hands_over_to_a_hidden_console(monkeypatch, tmp_path):
    """jobwatcher-app.exe (no terminal) starts jobwatcher.exe with its console hidden, the way a
    terminal runs it, and sends its errors to job_watcher_errors.log."""
    import subprocess
    import sys

    from jobwatcher import desktop

    scripts = tmp_path / "Scripts"
    scripts.mkdir()
    (scripts / "jobwatcher.exe").write_bytes(b"")
    started = {}

    class FakePopen:
        pid = 4321

        def __init__(self, cmd, **kw):
            started.update(cmd=cmd, **kw)

    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(sys, "executable", str(scripts / "pythonw.exe"))
    monkeypatch.setattr(sys, "stdout", None)
    monkeypatch.setattr(desktop, "RELAUNCHED", False)
    monkeypatch.setattr(desktop.subprocess, "Popen", FakePopen)
    assert desktop.hand_over_to_hidden_console(["--tray"]) is True
    assert started["cmd"] == [str(scripts / "jobwatcher.exe"), "--tray"]
    assert started["creationflags"] & desktop.CREATE_NO_WINDOW
    assert started["env"]["JOBWATCHER_RELAUNCHED"] == "1"
    assert started["stdout"] == subprocess.DEVNULL and started["stderr"] not in (None, subprocess.DEVNULL)

    monkeypatch.setattr(desktop, "RELAUNCHED", True)  # the copy it started doesn't hand over again
    assert desktop.hand_over_to_hidden_console([]) is False
    monkeypatch.setattr(desktop, "RELAUNCHED", False)
    monkeypatch.setattr(sys, "stdout", object())  # typed in a terminal: runs right there
    assert desktop.hand_over_to_hidden_console([]) is False


def test_installer_puts_a_shortcut_at_the_top_of_the_folder(monkeypatch, tmp_path):
    """Nobody should have to dig into .venv\\Scripts for the app: on Windows the installer adds a
    Pathfinder shortcut to the Pathfinder folder itself, as well as the Start menu and Desktop."""
    inst = _load("install/install.py", "jw_install_shortcuts")
    inst.configure(tmp_path)
    monkeypatch.setattr(inst, "windows_folder", lambda name: tmp_path / name)
    folders = inst.windows_shortcut_folders()
    assert tmp_path.resolve() in folders and tmp_path / "Programs" in folders and tmp_path / "Desktop" in folders


def test_uninstall_removes_a_link_to_the_app_but_not_the_app(tmp_path):
    inst = _load("install/install.py", "jw_install_remove")
    bundle = tmp_path / "Applications" / "Pathfinder.app"
    (bundle / "Contents").mkdir(parents=True)
    link = tmp_path / "Pathfinder.app"
    try:
        link.symlink_to(bundle, target_is_directory=True)
    except OSError:  # Windows without symlink rights; the Mac installer is the one that makes these
        pytest.skip("can't make symbolic links here")
    shortcut = tmp_path / "Pathfinder.lnk"
    shortcut.write_bytes(b"lnk")
    inst.remove_shortcut(link)
    inst.remove_shortcut(shortcut)
    assert not link.exists() and not link.is_symlink() and not shortcut.exists()
    assert (bundle / "Contents").is_dir()  # removing the link left the app itself alone
    inst.remove_shortcut(bundle)
    assert not bundle.exists()


def test_installer_retries_pip_without_the_cache(monkeypatch, tmp_path):
    """A locked file in pip's cache (antivirus, an earlier admin install) shouldn't stop setup."""
    import subprocess as sp
    inst = _load("install/install.py", "jw_install_pip")
    inst.configure(tmp_path)
    calls = []

    class Done:
        def __init__(self, code, err=""):
            self.returncode, self.stdout, self.stderr = code, "", err

    def fake_run(cmd, env=None, capture_output=None, text=None):
        calls.append((cmd, env))
        if len(calls) == 1:
            return Done(1, "ERROR: Could not install packages due to an OSError: [Errno 13] Permission denied: "
                           "'C:\\Users\\x\\AppData\\Local\\pip\\cache\\wheels\\proxy_tools.whl'")
        return Done(0)
    monkeypatch.setattr(inst.subprocess, "run", fake_run)
    inst.pip_install(["-e", "x[app]"])
    assert len(calls) == 2 and "--no-cache-dir" in calls[1][0] and "--no-cache-dir" not in calls[0][0]
    assert calls[0][1]["PIP_CACHE_DIR"].endswith("pip-cache")  # its own cache, not the shared one

    calls.clear()
    monkeypatch.setattr(inst.subprocess, "run", lambda cmd, **kw: calls.append(cmd) or Done(1, "No matching distribution"))
    try:
        inst.pip_install(["-e", "x[app]"])
    except sp.CalledProcessError:
        pass
    else:
        raise AssertionError("an ordinary pip failure should still fail")
    assert len(calls) == 1  # no retry for problems the cache can't cause


def test_your_own_searches():
    from jobwatcher.config import MAX_QUERY_WORDS, query_words, search_queries
    from jobwatcher import settings
    base = jw.load_config()
    s = {**base["search"], "sites": ["ashby", "lever"], "same_titles_as_jobs": False, "titles": ["Frontend"],
         "places": ["Vancouver"], "skip_words": [],
         "my_queries": ['site:jobs.ashbyhq.com   "React"  Canada', "", 'site:jobs.ashbyhq.com "React" Canada']}
    cfg = {**base, "search": s}
    got = search_queries(cfg)
    assert [q["mine"] for q in got] == [False, True]  # built first (both sites in one), yours once, spaces tidied
    assert got[0]["query"] == '(site:jobs.ashbyhq.com OR site:jobs.lever.co) (intitle:"Frontend") ("Vancouver")'
    assert got[0]["site"] == "ashby,lever"
    assert got[1]["query"] == 'site:jobs.ashbyhq.com "React" Canada'
    assert [q["mine"] for q in search_queries({**cfg, "search": {**s, "built_queries": False}})] == [True]
    assert search_queries({**cfg, "search": {**s, "built_queries": False, "my_queries": []}}) == []
    # a built search you removed doesn't run, but Settings still lists it so you can bring it back
    built = got[0]["query"]
    skipping = {**cfg, "search": {**s, "skipped_queries": [built.replace(" ", "  ")]}}
    assert built not in [q["query"] for q in search_queries(skipping)]
    listed = search_queries(skipping, include_removed=True)
    assert [q["removed"] for q in listed] == [True, False] and listed[0]["query"] == built
    assert settings._clean("lines", "site:a.com one\n\n  site:b.com  two ", "x") == ["site:a.com one", "site:b.com two"]
    with pytest.raises(jw.ConfigError):
        settings._clean("lines", ["site:a.com " + "x" * 2100], "Your own searches")
    assert "(yours)" in jw.describe_config(cfg)

    # Same titles as the job filter: every distinct title and every site is searched, in as few
    # searches as fit 32 words each; titles a search already covers are left out
    titles = ["Software Engineer", "Software Developer", "Web Developer", "Frontend", "Front End", "Front-End",
              "Full Stack", "Full-Stack", "Fullstack", "UI Engineer", "Product Engineer", "React", "JavaScript",
              "Senior Frontend Engineer", "react"]
    s2 = {**base["search"], "sites": ["ashby", "greenhouse", "lever"], "same_titles_as_jobs": True,
          "places": ["Toronto", "Vancouver", "Ottawa", "Canada", "canada"], "skip_words": ["India", "India"], "my_queries": []}
    built = search_queries({**base, "titles_include": titles, "search": s2})
    assert all(query_words(q["query"]) <= MAX_QUERY_WORDS for q in built)
    searched = " ".join(q["query"] for q in built)
    distinct = ["Software Engineer", "Software Developer", "Web Developer", "Frontend", "Front End", "Full Stack",
                "Fullstack", "UI Engineer", "Product Engineer", "React", "JavaScript"]
    assert all(f'intitle:"{t}"' in searched for t in distinct)
    for gone in ("Front-End", "Full-Stack", "Senior Frontend Engineer", "react"):
        assert f'intitle:"{gone}"' not in searched
    for host in ("jobs.ashbyhq.com", "greenhouse.io", "jobs.lever.co"):  # each site with every title
        assert all(f'intitle:"{t}"' in " ".join(q["query"] for q in built if f"site:{host}" in q["query"]) for t in distinct)
    one_each = len(jw.config.built_searches("jobs.ashbyhq.com", distinct, s2["places"], ["India"]))
    assert len(built) < 3 * one_each  # fewer than one set of searches per site
    assert all(q["query"].count("-India") == 1 and q["query"].count('"Canada"') == 1 for q in built)


def test_a_half_merged_file_is_not_copied(tmp_path, monkeypatch):
    """A pull that stopped on a conflict leaves <<<<<<< markers; your copy starts from the shared
    defaults instead of from a broken file."""
    from jobwatcher.config import make_my_copies
    defaults = tmp_path / "defaults"
    defaults.mkdir()
    (defaults / "config.toml").write_text('[jobs]\nmax_age_hours = 24\n[tracker]\ncompanies_file = "companies.csv"\n')
    (defaults / "companies.csv").write_text("company\nShared Co\n")
    monkeypatch.setattr(jw.config, "defaults_dir", lambda: defaults)
    home = tmp_path / "home"
    home.mkdir()
    (home / "config.toml").write_text("[jobs]\n<<<<<<< HEAD\nmax_age_hours = 6\n=======\nmax_age_hours = 24\n>>>>>>> origin/main\n")
    (home / "companies.csv").write_text("company\n<<<<<<< Updated upstream\nA\n=======\nB\n>>>>>>> Stashed changes\n")
    make_my_copies(home)
    jw.config_from_text((home / "my_settings.toml").read_text())  # parses
    assert (home / "my_companies.csv").read_text() == "company\nShared Co\n"


def test_job_watcher_shortcuts_become_pathfinder(tmp_path):
    """Job Watcher is called Pathfinder now: shortcuts the installer recorded take the new name and
    open the same program, a `pathfinder` command joins `jobwatcher`, and nothing else is touched."""
    from jobwatcher import desktop
    venv = tmp_path / ".venv"
    venv.mkdir()
    lnk = tmp_path / "Job Watcher.lnk"
    lnk.write_bytes(b"shortcut")
    apps = tmp_path / "apps"
    apps.mkdir()
    entry = apps / "jobwatcher.desktop"
    entry.write_text("[Desktop Entry]\nType=Application\nName=Job Watcher\nExec=x\n", encoding="utf-8")
    here = tmp_path / "Job Watcher.desktop"
    here.write_text(entry.read_text(encoding="utf-8"), encoding="utf-8")
    bundle = tmp_path / "Applications" / "Job Watcher.app"
    (bundle / "Contents").mkdir(parents=True)
    (bundle / "Contents" / "Info.plist").write_text(
        "<dict><key>CFBundleName</key><string>Job Watcher</string></dict>", encoding="utf-8")
    link = tmp_path / "top" / "Job Watcher.app"
    link.parent.mkdir()
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    command = bin_dir / "jobwatcher"
    try:
        link.symlink_to(bundle, target_is_directory=True)
        command.symlink_to(tmp_path / "jobwatcher.exe")
    except OSError:
        pytest.skip("can't make symbolic links here")
    untouched = tmp_path / "Mine.lnk"
    untouched.write_bytes(b"yours")
    made = {"shortcuts": [str(lnk), str(entry), str(here), str(bundle), str(link), str(untouched)],
            "command": str(command), "path_entry": None}
    (venv / "jobwatcher-install.json").write_text(json.dumps(made), encoding="utf-8")

    done = desktop.migrate_install(tmp_path)
    assert done and not lnk.exists() and (tmp_path / "Pathfinder.lnk").read_bytes() == b"shortcut"
    assert "Name=Pathfinder" in entry.read_text(encoding="utf-8")
    assert (tmp_path / "Pathfinder.desktop").exists() and "Name=Pathfinder" in (tmp_path / "Pathfinder.desktop").read_text()
    renamed = tmp_path / "Applications" / "Pathfinder.app"
    assert renamed.is_dir() and "<string>Pathfinder</string>" in (renamed / "Contents" / "Info.plist").read_text()
    new_link = tmp_path / "top" / "Pathfinder.app"
    assert new_link.is_symlink() and new_link.resolve() == renamed.resolve() and not link.is_symlink()
    assert (bin_dir / "pathfinder").is_symlink() and os.readlink(bin_dir / "pathfinder") == os.readlink(command)
    assert untouched.read_bytes() == b"yours"
    saved = json.loads((venv / "jobwatcher-install.json").read_text(encoding="utf-8"))
    assert str(tmp_path / "Pathfinder.lnk") in saved["shortcuts"] and str(untouched) in saved["shortcuts"]
    assert saved["commands"] == [str(command), str(bin_dir / "pathfinder")]
    assert desktop.migrate_install(tmp_path) == []  # once is enough

    win = tmp_path / "win"
    (win / ".venv").mkdir(parents=True)
    shim = win / "jobwatcher.cmd"
    shim.write_text('@"C:\\x\\jobwatcher.exe" %*\r\n', encoding="utf-8")
    (win / ".venv" / "jobwatcher-install.json").write_text(json.dumps({"shortcuts": [], "command": str(shim)}))
    desktop.migrate_install(win)
    assert (win / "pathfinder.cmd").read_bytes() == shim.read_bytes()  # Windows: a copy of the command file
    assert desktop.migrate_install(tmp_path / "nothing installed here") == []


def test_pathfinder_logo_files():
    """One logo everywhere: the .ico has every size Windows asks for, small ones as plain bitmaps
    (.NET's Icon class needs them), and the SVG the window, the app and the README use."""
    import struct
    from jobwatcher import desktop
    assets = Path(desktop.__file__).resolve().parent / "assets"
    data = (assets / "icon.ico").read_bytes()
    frames = {}
    for i in range(struct.unpack("<HHH", data[:6])[2]):
        w, _h, _c, _r, _p, _b, size, off = struct.unpack("<BBBBHHII", data[6 + 16 * i:22 + 16 * i])
        frames[w or 256] = "png" if data[off:off + 4] == b"\x89PNG" else "bmp"
    assert frames == {16: "bmp", 24: "bmp", 32: "bmp", 48: "bmp", 64: "bmp", 128: "bmp", 256: "png"}
    assert "Pathfinder" in (assets / "logo.svg").read_text(encoding="utf-8")
    assert desktop.use_own_taskbar_icon("linux") is False  # only Windows needs its own taskbar ID


@pytest.mark.skipif(__import__("shutil").which("git") is None, reason="needs git")
def test_edits_to_the_shared_files_move_into_yours(tmp_path):
    """Someone types their settings straight into config.toml (the shared file) instead of Settings.
    Pathfinder reads my_settings.toml, and an update puts config.toml back, so those edits used to
    vanish. Now they move into my_settings.toml (and my_companies.csv) first, and a copy is kept."""
    pytest.importorskip("tomlkit")  # the app's packages; the first CI step runs without them
    import subprocess
    from jobwatcher.config import config_from_text, keep_shared_file_edits, make_my_copies
    home = tmp_path / "clone"
    home.mkdir()
    shared_cfg = (Path(jw.__file__).resolve().parent.parent / "config.toml").read_text(encoding="utf-8")
    (home / "config.toml").write_text(shared_cfg, encoding="utf-8")
    (home / "companies.csv").write_text("priority,region,company,board,slug\n1,Canada,Shared Co,greenhouse,shared\n",
                                        encoding="utf-8")
    git = lambda *a: subprocess.run(["git", "-C", str(home), *a], check=True, capture_output=True)
    git("init", "-q")
    git("-c", "user.email=t@t", "-c", "user.name=t", "add", "config.toml", "companies.csv")
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "shared")
    make_my_copies(home)
    # a setting changed in the app first, which the hand edits must not undo
    mine = home / "my_settings.toml"
    mine.write_text(mine.read_text(encoding="utf-8").replace("max_age_hours = 24", "max_age_hours = 48"), encoding="utf-8")
    edited = (shared_cfg.replace('provider = "serper"', 'provider = "serpapi"')
              .replace('sites = ["ashby", "greenhouse", "lever"]', 'sites = ["ashby", "workday"]')
              .replace('places = ["Toronto", "Vancouver", "Ottawa", "Canada"]', 'places = ["Surrey", "BC"]')
              .replace('"Victoria", "Kelowna"]', '"Victoria", "Kelowna", "Abbotsford"]')
              .replace("# parallel_requests = 8", "parallel_requests = 4"))
    assert edited != shared_cfg
    (home / "config.toml").write_text(edited, encoding="utf-8")
    with (home / "companies.csv").open("a", encoding="utf-8") as f:
        f.write("2,Canada,Hand Added,lever,handadded\n")

    assert keep_shared_file_edits(home, force=True) == ["config.toml", "companies.csv"]
    cfg, _ = config_from_text(mine.read_text(encoding="utf-8"))
    s = cfg["search"]
    assert s["provider"] == "serpapi" and s["sites"] == ["ashby", "workday"] and s["places"] == ["Surrey", "BC"]
    assert "Abbotsford" in cfg["regions"][0]["match"] and cfg["max_posted_age_hours"] == 48
    assert "parallel_requests = 4" in mine.read_text(encoding="utf-8")
    assert (home / "config.toml").read_text(encoding="utf-8") == shared_cfg  # the shared file is back
    assert (home / "config.toml.your-edits").read_text(encoding="utf-8") == edited
    assert "Hand Added" in (home / "my_companies.csv").read_text(encoding="utf-8")
    assert "Hand Added" not in (home / "companies.csv").read_text(encoding="utf-8")
    assert keep_shared_file_edits(home, force=True) == []  # nothing left to move


def test_sites_per_search_caps_how_many_sites_share_a_search():
    """Sites in one search share its result pages, so too many per search finds fewer companies.
    sites_per_search caps it (2 by default); every site and title is still searched, and places can
    be left empty to search everywhere."""
    from jobwatcher.config import built_searches, query_words
    hosts = ["jobs.ashbyhq.com", "greenhouse.io", "jobs.lever.co", "apply.workable.com", "jobs.smartrecruiters.com"]
    titles = ["Frontend", "Full Stack", "Software Engineer"]
    for cap, most in ((1, 1), (2, 2), (3, 3), (0, 5)):
        got = built_searches(hosts, titles, [], ["India"], cap)
        assert max(q.count("site:") for q in got) == most
        for host in hosts:  # every site, with every title
            mine = " ".join(q for q in got if f"site:{host}" in q)
            assert all(f'intitle:"{t}"' in mine for t in titles)
        assert all(query_words(q) <= 32 and '"Canada"' not in q and q.endswith("-India") for q in got)
    assert len(built_searches(hosts, titles, [], [], 2)) == 3  # 5 sites, two at a time


def test_title_word_says_why_a_job_counted():
    from jobwatcher.filters import Rules
    cfg = jw.load_config()
    rules = Rules({**cfg, "titles_include": ["Frontend", "Full Stack", "React"]})
    assert rules.title_word("Senior Full Stack Engineer (React)") == "Full Stack"
    assert rules.title_word("frontend developer") == "Frontend"
    assert rules.title_word("Data Scientist") == ""


def test_greenhouse_reads_the_list_without_descriptions(monkeypatch):
    """A big Greenhouse board's descriptions ran past 30 MB in one request. The list comes without
    them now; a description is fetched only for a posting that could match, through load_detail."""
    from jobwatcher import boards
    asked = []

    def fake_get_json(url, params=None):
        asked.append((url, params))
        if url.endswith("/jobs"):
            return {"jobs": [{"id": 7, "title": "Frontend Engineer", "location": {"name": "Toronto"},
                              "absolute_url": "https://x/7", "first_published": "2026-11-28T10:00:00Z"}]}
        return {"content": "&lt;p&gt;React and TypeScript&lt;/p&gt;"}
    monkeypatch.setattr(boards, "get_json", fake_get_json)
    res = boards.fetch_greenhouse("acme")
    assert asked == [("https://boards-api.greenhouse.io/v1/boards/acme/jobs", None)]  # no content=true
    job = res["jobs"][0]
    assert job["text"] is None and job["locations"] == ["Toronto"]
    assert "React and TypeScript" in job["load_detail"]()["text"]
    assert asked[-1][0] == "https://boards-api.greenhouse.io/v1/boards/acme/jobs/7"


def test_an_email_never_waits_on_a_network_name_lookup(monkeypatch):
    """make_msgid() without a domain asks the network for this computer's name, which hung every
    macOS test machine; the Message-ID now uses the sender's domain."""
    import socket
    import outreach

    def no_lookups(*a, **k):
        raise AssertionError("looked up a host name")
    monkeypatch.setattr(socket, "getfqdn", no_lookups)
    e = {"to": "rita@maple.example", "subject": "Hello", "body": "Hi Rita"}
    assert outreach.build_message(e, "Sam <sam@example.com>")["Message-ID"].endswith("@example.com>")
    assert outreach.build_message(e, "", unsent=True)["Message-ID"].endswith("@pathfinder.local>")


def test_all_postings_csv_keeps_only_the_last_day(tmp_path):
    from jobwatcher.store import PostingStore
    now = dt.datetime(2026, 11, 29, 12, tzinfo=dt.timezone.utc)
    store = PostingStore(tmp_path / "p.db")
    for key, hours_ago in (("old", 30), ("new", 3)):
        store.save_board("greenhouse:a", "A", "greenhouse",
                         [{"key": key, "title": key, "url": "u", "locations": []}],
                         now - dt.timedelta(hours=hours_ago), complete=False, first_time=False)
    store.export_csv(tmp_path / "day.csv", set(), now=now)
    store.export_csv(tmp_path / "all.csv", set(), hours=0, now=now)
    store.close()
    day = (tmp_path / "day.csv").read_text(encoding="utf-8-sig")
    assert ",new," in day and ",old," not in day
    assert ",old," in (tmp_path / "all.csv").read_text(encoding="utf-8-sig")


def test_gem_bamboohr_breezy_and_rippling_boards(monkeypatch):
    """The four newer boards, from the response shapes their public feeds return."""
    from jobwatcher import boards
    feeds = {
        "https://api.gem.com/job_board/v0/nominal/job_posts/": [{
            "id": "g1", "title": "Frontend Engineer", "absolute_url": "https://jobs.gem.com/nominal/g1",
            "content_plain": "React and TypeScript", "first_published_at": "2026-11-28T10:00:00Z",
            "location": {"name": "Toronto, Canada"}, "location_type": "remote",
            "offices": [{"name": "Toronto", "location": {"name": "Toronto, Canada"}}]}],
        "https://acme.bamboohr.com/careers/list": {"meta": {"totalCount": 1}, "result": [{
            "id": "168", "jobOpeningName": "Full Stack Developer", "isRemote": None, "locationType": "1",
            "atsLocation": {"country": "Canada", "state": None, "province": "Ontario", "city": "Toronto"}}]},
        "https://acme.bamboohr.com/careers/168/detail": {"result": {"jobOpening": {
            "description": "<p>Node and React</p>", "datePosted": "2026-11-27"}}},
        "https://acme.breezy.hr/json": [{
            "id": "b1", "name": "Web Developer", "url": "https://acme.breezy.hr/p/b1-web-developer",
            "published_date": "2026-11-28T00:00:00.673Z",
            "location": {"name": "Vancouver, BC", "country": {"name": "Canada"}, "is_remote": False},
            "locations": [{"name": "Vancouver, BC", "country": {"name": "Canada"}, "is_remote": False}]}],
        "https://api.rippling.com/platform/api/ats/v1/board/swag/jobs": [
            {"uuid": "r1", "name": "Software Engineer", "url": "https://ats.rippling.com/swag/jobs/r1",
             "workLocation": {"label": "Toronto, ON"}},
            {"uuid": "r1", "name": "Software Engineer", "url": "https://ats.rippling.com/swag/jobs/r1",
             "workLocation": {"label": "Vancouver, BC"}}],
    }
    monkeypatch.setattr(boards, "get_json", lambda url, params=None: feeds.get(url))
    pages = []
    monkeypatch.setattr(boards, "_page_detail", lambda url: pages.append(url) or {"text": "React"})

    gem = boards.fetch_gem("nominal")["jobs"][0]
    assert gem["key"] == "gem:nominal:g1" and gem["text"] == "React and TypeScript"
    assert gem["locations"] == ["Toronto, Canada", "Remote Toronto, Canada"]
    assert gem["posted"].day == 28

    bamboo = boards.fetch_bamboohr("Acme")["jobs"][0]
    assert bamboo["url"] == "https://acme.bamboohr.com/careers/168"
    assert bamboo["locations"] == ["Toronto, Ontario, Canada", "Remote Canada"] and bamboo["text"] is None
    detail = bamboo["load_detail"]()
    assert detail["text"] == "Node and React" and detail["posted"].day == 27

    breezy = boards.fetch_breezy("acme")["jobs"][0]
    assert breezy["locations"] == ["Vancouver, BC, Canada"] and breezy["posted"].day == 28

    rip = boards.fetch_rippling("swag")["jobs"]
    assert len(rip) == 1 and rip[0]["locations"] == ["Toronto, ON", "Vancouver, BC"]  # one job, two places
    assert rip[0]["load_detail"] is not None

    for missing in (boards.fetch_gem("nope"), boards.fetch_bamboohr("nope"), boards.fetch_breezy("nope"),
                    boards.fetch_rippling("nope"), boards.fetch_bamboohr("bad/slug")):
        assert missing is None


def test_new_boards_are_guessed_only_when_the_company_names_them(monkeypatch):
    from jobwatcher import boards
    tried = []
    for name in ("gem", "bamboohr", "breezy", "rippling", "greenhouse", "ashby", "lever",
                 "smartrecruiters", "workable"):
        monkeypatch.setitem(boards.FETCHERS, name, lambda slug, host=None, auto=False, n=name: tried.append(n))
    boards.load_company("Acme", {})
    assert not set(tried) & set(boards.HINT_ONLY)
    tried.clear()
    boards.load_company("Acme", {}, only=boards.ATS_HINTS["breezy"])
    assert set(tried) == {"breezy"}


def test_open_company_list_keeps_only_boards_with_jobs_for_you(tmp_path, monkeypatch):
    from jobwatcher import boards
    from jobwatcher import openlists as explore
    from jobwatcher.filters import Rules
    monkeypatch.setattr(explore, "BASE", tmp_path)
    listing = {"boards": {"greenhouse": ["near", "far", "watched"], "lever": ["closeby"], "personio": ["eu"]}}
    monkeypatch.setattr(explore, "download_list", lambda: listing)
    jobs = {"near": [{"title": "Frontend Engineer", "locations": ["Vancouver, BC"]}],
            "far": [{"title": "Frontend Engineer", "locations": ["Berlin"]}],
            "closeby": [{"title": "Sales Lead", "locations": ["Vancouver, BC"]}]}
    read = []

    def fetcher(slug, host=None, auto=False):
        read.append(slug)
        return {"slug": slug, "jobs": jobs[slug]}
    for name in ("greenhouse", "lever"):
        monkeypatch.setitem(boards.FETCHERS, name, fetcher)
    cfg = jw.load_config()
    cfg["explore"] = {"enabled": True, "boards_per_run": 10, "recheck_days": 60}
    cfg["parallel_requests"] = 2
    rules = Rules({**cfg, "titles_include": ["Frontend"], "titles_exclude": [],
                   "regions": [{"name": "BC", "match": ["Vancouver", "BC"]}]})
    rows = [{"company": "Watched", "board": "greenhouse", "slug": "watched"}]
    state = {}
    now = dt.datetime(2026, 11, 29, 12, tzinfo=dt.timezone.utc)
    assert explore.explore(cfg, state, rows, rules, now) is True
    assert sorted(read) == ["closeby", "far", "near"]  # the watched board and Personio are not read
    assert [(r["board"], r["slug"], r["region"]) for r in rows[1:]] == [("greenhouse", "near", "From open company lists")]
    assert (tmp_path / explore.LIST_FILE).exists()
    read.clear()
    assert explore.explore(cfg, state, rows, rules, now + dt.timedelta(days=1)) is False
    assert read == []  # checked boards wait 60 days
    assert explore.progress(state, cfg)["checked"] == 3


def _search_setup(monkeypatch, results):
    from jobwatcher import discovery
    monkeypatch.setenv("SERPER_API_KEY", "k")
    monkeypatch.setattr(discovery, "search_page", lambda provider, key, query, page, look_back, country="": results[query])
    cfg = jw.load_config()
    cfg["search"] = {**cfg["search"], "enabled": True, "provider": "serper", "built_queries": False,
                     "my_queries": list(results), "pages_per_query": 1, "monthly_query_limit": 1000,
                     "judge_after_runs": 2, "remove_weak_searches": True}
    return discovery, cfg


def test_each_search_keeps_its_results_and_a_score(monkeypatch):
    results = {
        "site:greenhouse.io frontend": [("https://job-boards.greenhouse.io/newco/jobs/1", "Frontend at Newco"),
                                        ("https://job-boards.greenhouse.io/known/jobs/2", "Known job"),
                                        ("https://example.com/blog", "A blog post")],
        "site:greenhouse.io react": [("https://job-boards.greenhouse.io/known/jobs/3", "Known again")],
    }
    discovery, cfg = _search_setup(monkeypatch, results)
    rows = [{"company": "Known", "board": "greenhouse", "slug": "known", "enabled": "yes"}]
    state = {"companies": {}, "jobs": {}}
    added = []
    listener = jw.on_event(lambda kind, data: added.append(data["company"]) if kind == "company_added" else None)
    try:
        discovery.run_search(cfg, state, rows, dt.datetime(2026, 11, 29, tzinfo=dt.timezone.utc))
    finally:
        jw.off_event(listener)
    assert added == ["Newco"]
    run = state["search"]["history"][-1]
    assert [h["outcome"] for h in run["searches"][0]["results"]] == ["added", "watched", "not_board"]
    assert run["searches"][0]["results"][0]["company"] == "Newco"
    s1, s2 = (state["search"]["scores"][q] for q in results)
    assert (s1["runs"], s1["new"], s1["overlap"], s1["results"], s1["companies"]) == (1, 1, 1, 3, ["Newco"])
    assert (s2["new"], s2["overlap"]) == (0, 1)


def test_searches_that_stop_paying_off_are_taken_out_and_can_come_back(monkeypatch):
    results = {
        "finds-nothing": [("https://job-boards.greenhouse.io/known/jobs/3", "Known again")],
        "finds-wrong-companies": [("https://job-boards.greenhouse.io/wrongco/jobs/1", "Sales at Wrongco")],
        "finds-good-companies": [("https://job-boards.greenhouse.io/goodco/jobs/1", "Frontend at Goodco")],
    }
    discovery, cfg = _search_setup(monkeypatch, results)
    rows = [{"company": "Known", "board": "greenhouse", "slug": "known", "enabled": "yes"}]
    state = {"companies": {}, "jobs": {"k1": {"company": "Goodco", "title": "Frontend Engineer"}}}
    when = dt.datetime(2026, 11, 29, tzinfo=dt.timezone.utc)
    for run in range(4):
        discovery.run_search(cfg, state, rows, when + dt.timedelta(days=run))
        retired = state["search"].get("retired", {})
        if run == 1:  # two runs (judge_after_runs) with no new companies
            assert set(retired) == {"finds-nothing"} and "No new companies in 2 runs" in retired["finds-nothing"]["reason"]
            assert "100% of its results were companies you already watch" in retired["finds-nothing"]["reason"]
    # its company never had a job for you: out after twice as many runs; the one with a match stays
    assert set(retired) == {"finds-nothing", "finds-wrong-companies"}
    assert "haven't had a job for you" in retired["finds-wrong-companies"]["reason"]
    sent = [q["query"] for q in jw.search_queries(cfg, retired=retired)]
    assert sent == ["finds-good-companies"]
    listed = {q["query"]: q for q in jw.search_queries(cfg, include_removed=True, retired=retired)}
    assert listed["finds-nothing"]["removed"] and listed["finds-nothing"]["retired"]
    discovery.bring_back_search(state, "finds-nothing")
    assert "finds-nothing" not in state["search"]["retired"] and "finds-nothing" not in state["search"]["scores"]
    cfg["search"]["remove_weak_searches"] = False
    assert discovery.retire_weak_searches(cfg, state, when) == []


def test_companies_with_no_board_get_one_found(monkeypatch):
    """The open company list first (no search), then one search each: a board must belong to the
    company, a careers page is taken for a company with none, and a page on a system Pathfinder
    can't read is named."""
    from jobwatcher import boards, discovery, openlists
    monkeypatch.setenv("SERPER_API_KEY", "k")
    monkeypatch.setattr(openlists, "load_list", lambda state, now: [("breezy", "acmeco"), ("greenhouse", "bolt")])
    monkeypatch.setitem(boards.FETCHERS, "breezy", lambda slug, host=None, auto=False: {"slug": slug, "jobs": []})
    searches = {
        '"Bolt Labs"': [("https://job-boards.greenhouse.io/othercorp", "Other Corp jobs"),
                        ("https://jobs.lever.co/bolt", "Bolt Labs - Jobs")],
        '"Quiet Co"': [],
        '"New Co" careers jobs': [("https://www.linkedin.com/company/newco", "New Co | LinkedIn"),
                                  ("https://newco.com/careers", "Careers at New Co")],
    }
    asked = []

    def fake_search(provider, key, query, page, look_back, country=""):
        asked.append(query)
        return next(v for k, v in searches.items() if query.startswith(k))
    monkeypatch.setattr(discovery, "search_page", fake_search)
    monkeypatch.setattr(discovery, "robots_allow", lambda url: True)
    monkeypatch.setattr(discovery, "get_page",
                        lambda url, **k: (url, '<script src="https://jobs.jobvite.com/quiet/widget.js"></script>'))
    cfg = jw.load_config()
    cfg["explore"] = {**cfg["explore"], "enabled": True}
    cfg["search"] = {**cfg["search"], "provider": "serper", "career_page_lookups_per_run": 10}
    rows = [{"company": "Acme Co", "board": "auto", "enabled": "yes"},
            {"company": "Bolt Labs", "board": "website", "careers_url": "https://bolt.dev/careers", "enabled": "yes"},
            {"company": "Quiet Co", "board": "website", "careers_url": "https://quiet.co/careers", "enabled": "yes"},
            {"company": "New Co", "board": "auto", "enabled": "yes"},
            {"company": "Fine Co", "board": "greenhouse", "slug": "fineco", "enabled": "yes"}]
    state = {"companies": {"Acme Co": {"result": "NOT FOUND"}, "Bolt Labs": {"result": "NO JOBS READ"},
                           "Quiet Co": {"result": "NO JOBS READ"}, "New Co": {"result": "NOT FOUND"},
                           "Fine Co": {"result": "OK"}}, "jobs": {}}
    now = dt.datetime(2026, 11, 29, 17, tzinfo=dt.timezone.utc)
    assert discovery.find_career_pages(cfg, state, rows, now) is True
    by = {r["company"]: r for r in rows}
    assert (by["Acme Co"]["board"], by["Acme Co"]["slug"]) == ("breezy", "acmeco")  # from the open list, no search
    assert not any("Acme" in q for q in asked)
    # "bolt" in the list is not Bolt Labs: only a full-name match counts, so it was searched for instead
    assert (by["Bolt Labs"]["board"], by["Bolt Labs"]["slug"]) == ("lever", "bolt")  # not Other Corp's board
    assert by["New Co"]["board"] == "website" and by["New Co"]["careers_url"] == "https://newco.com/careers"
    assert by["Fine Co"]["board"] == "greenhouse" and len(asked) == 3
    assert state["missing_boards"] == {"Quiet Co": {"reason": "no_jobs", "looked_up": "2026-11-29", "system": "Jobvite"}}
    asked.clear()
    discovery.find_career_pages(cfg, state, rows, now + dt.timedelta(days=1))
    assert asked == []  # found ones leave the queue; Quiet Co waits 60 days before another search


def test_a_run_tells_you_which_companies_it_added(monkeypatch):
    from jobwatcher import alerts
    sent = []
    monkeypatch.setattr(alerts, "send", lambda cfg, title, message, url=None: sent.append((title, message)) or True)
    assert alerts.companies_added({}, [("Newco", "search"), ("Acme", "open company list")])
    assert sent == [("2 companies added to Pathfinder", "Newco, Acme")]
    many = [(f"Co {i}", "search") for i in range(15)]
    assert alerts.companies_message(many)[1].endswith("and 3 more")


def test_the_open_list_downloads_though_github_serves_it_as_text(monkeypatch):
    """raw.githubusercontent.com labels the file text/plain; the JSON-only reader refused it."""
    from jobwatcher import openlists, website
    monkeypatch.setattr(website, "get_page", lambda url, **k: (url, '{"boards": {"greenhouse": ["acme"]}}'))
    assert openlists.download_list() == {"boards": {"greenhouse": ["acme"]}}

    def refused(url, **k):
        raise jw.RateLimited("raw.githubusercontent.com asked to slow down")
    monkeypatch.setattr(website, "get_page", refused)
    assert openlists.download_list() is None


def test_a_slow_site_or_another_orgs_board_never_spoils_a_lookup(monkeypatch):
    """A careers site that refuses (429) is skipped instead of failing the run, and a board whose
    result merely mentions the company (Hillel at SFU) isn't taken as the company's own."""
    from jobwatcher import discovery
    monkeypatch.setenv("SERPER_API_KEY", "k")
    results = {
        "Simon Fraser University": [("https://job-boards.greenhouse.io/hillel", "Hillel at Simon Fraser University")],
        "Vancity": [],
        "Copperleaf": [("https://jobs.smartrecruiters.com/IFS1", "Copperleaf - Software Developer"),
                       ("https://jobs.lever.co/copperleaf", "Jobs at Copperleaf")],
    }
    monkeypatch.setattr(discovery, "search_page",
                        lambda provider, key, query, page, look_back, country="":
                        next(v for k, v in results.items() if f'"{k}"' in query))

    def refuses(url):
        raise jw.RateLimited("www.vancity.com asked to slow down")
    monkeypatch.setattr(discovery, "robots_allow", refuses)
    cfg = jw.load_config()
    cfg["explore"] = {**cfg["explore"], "enabled": False}
    cfg["search"] = {**cfg["search"], "provider": "serper"}
    rows = [{"company": c, "board": "website", "careers_url": f"https://{c.split()[0].lower()}.example/careers",
             "enabled": "yes"} for c in results]
    state = {"companies": {c: {"result": "NO JOBS READ"} for c in results}, "jobs": {}}
    discovery.find_career_pages(cfg, state, rows, dt.datetime(2026, 11, 29, 17, tzinfo=dt.timezone.utc), all_now=True)
    by = {r["company"]: r for r in rows}
    assert by["Simon Fraser University"]["board"] == "website"
    assert by["Vancity"]["board"] == "website" and state["missing_boards"]["Vancity"]["looked_up"]
    # a title naming the company isn't enough (IFS's board); the board's own name has to be the company's
    assert (by["Copperleaf"]["board"], by["Copperleaf"]["slug"]) == ("lever", "copperleaf")


def test_postings_from_removed_feeds_are_cleared(tmp_path):
    from jobwatcher.store import PostingStore
    now = dt.datetime(2026, 11, 29, 12, tzinfo=dt.timezone.utc)
    store = PostingStore(tmp_path / "p.db")
    store.save_board("weworkremotely:glean", "Glean", "weworkremotely",
                     [{"key": "weworkremotely:1", "title": "Dev", "url": "u", "locations": []}], now,
                     complete=False, first_time=False)
    store.save_board("greenhouse:a", "A", "greenhouse",
                     [{"key": "greenhouse:a:1", "title": "Dev", "url": "u", "locations": []}], now,
                     complete=False, first_time=False)
    assert store.forget_providers(jw.DROPPED_SOURCES) == 1
    assert [r["key"] for r in store.db.execute("SELECT key FROM postings")] == ["greenhouse:a:1"]
    store.close()


def test_each_company_gets_a_home_page_to_look_from():
    from jobwatcher.discovery import companies_without_boards, home_page
    assert home_page({"domain": "acme.com"}) == "https://acme.com/"
    assert home_page({"careers_url": "https://careers.fraserhealth.ca/jobs"}) == "https://fraserhealth.ca/"
    assert home_page({"careers_url": "aritzia.com/en/careers"}) == "https://aritzia.com/"
    assert home_page({"careers_url": "https://acme.wd3.myworkdayjobs.com/External"}) == ""  # a job system, not theirs
    assert home_page({}) == ""
    rows = [{"company": "Quiet Co", "board": "website", "careers_url": "https://quiet.co/careers", "enabled": "yes"},
            {"company": "Read Co", "board": "greenhouse", "slug": "read", "enabled": "yes"},
            {"company": "Off Co", "board": "auto", "enabled": "no"}]
    state = {"companies": {"Quiet Co": {"result": "NO JOBS READ"}, "Read Co": {"result": "OK"}},
             "missing_boards": {"Quiet Co": {"system": "Jobvite", "looked_up": "2026-11-29"}}}
    got = companies_without_boards(rows, state)
    assert [(m["company"], m["system"], m["home_page"]) for m in got] == [("Quiet Co", "Jobvite", "https://quiet.co/")]


def test_the_no_board_list_works_before_any_run():
    from jobwatcher.discovery import companies_without_boards
    rows = [{"company": "New Co", "board": "auto"},
            {"company": "Has Page", "board": "auto", "careers_url": "https://haspage.co/careers"}]
    # New Co has nothing to read; Has Page's careers page gets read on the first run before it's judged
    assert [m["company"] for m in companies_without_boards(rows, {})] == ["New Co"]


def test_a_paused_board_keeps_its_last_result_for_the_no_board_list():
    from jobwatcher.discovery import companies_without_boards
    rows = [{"company": "Quiet Co", "board": "website", "careers_url": "https://quiet.co/careers", "enabled": "yes"}]
    state = {"companies": {"Quiet Co": {"result": "RETRY", "before": "NO JOBS READ"}}}
    assert [m["reason"] for m in companies_without_boards(rows, state)] == ["no_jobs"]


class _Robots:
    def can_fetch(self, *a):
        return True

    def site_maps(self):
        return None


def _site(monkeypatch, pages):
    """Serve fake web pages to the careers-site reader."""
    from jobwatcher import website
    asked = []

    def get_page(url, **k):
        asked.append(url)
        return (url, pages[url]) if url in pages else None
    monkeypatch.setattr(website, "get_page", get_page)
    monkeypatch.setattr(website, "robots_allow", lambda url: True)
    monkeypatch.setattr(website, "robots_for", lambda url: _Robots())
    monkeypatch.setitem(jw.SETTINGS, "rules",
                        type("Rules", (), {"title_ok": staticmethod(lambda t: "developer" in t.lower())})())
    jw.SETTINGS.setdefault("website_pages", {})
    jw.SETTINGS.setdefault("window_days", 2)
    jw.SETTINGS.setdefault("site_pages_per_run", 5)
    return website, asked


def test_adp_workforce_now_careers_pages_are_read(monkeypatch):
    from jobwatcher import systems
    cid = "b9e0fa4e-f2f2-46b4-b31f-3d2628413887"
    careers = (f"https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid={cid}"
               "&ccId=19000101_000001&lang=en_CA&selectedMenuKey=CareerCenter")
    calls = []

    def fake_json(url, params=None):
        calls.append((url, dict(params or {})))
        if url == systems.ADP_API:
            return {"jobRequisitions": [{
                "itemID": "9201923198112_199", "requisitionTitle": "Full Stack Developer",
                "postDate": "2026-11-27T07:50:00",
                "requisitionLocations": [{"nameCode": {"shortName": "Vancouver HQ, Vancouver, BC, CA"},
                                          "address": {"cityName": "Vancouver",
                                                      "countrySubdivisionLevel1": {"codeValue": "BC"},
                                                      "country": {"codeValue": "CA"}}}]}],
                "meta": {"startSequence": 1, "totalNumber": 1}}
        if url.endswith("/9201923198112_199"):
            return {"itemID": "9201923198112_199", "requisitionDescription": "<p>React and Node</p>"}
        return None
    monkeypatch.setattr(systems, "get_json", fake_json)
    found = systems.detect(careers, careers, "")
    assert found == ("adp", {"cid": cid, "cc": "19000101_000001", "lang": "en_CA"})
    res = systems.read(*found, careers)
    job = res["jobs"][0]
    assert job["title"] == "Full Stack Developer" and job["locations"][0] == "Vancouver, BC, CA"
    assert job["posted"].day == 27 and job["url"].endswith("&jobId=9201923198112_199")
    assert calls[0][1]["$top"] == 100 and calls[0][1]["cid"] == cid
    assert job["load_detail"]() == {"text": "React and Node"}
    # an ADP link inside a company's own careers page is found too
    page = f'<a href="{careers.replace("&", "&amp;")}">See openings</a>'
    assert systems.detect("https://freshprep.ca/careers", "https://freshprep.ca/careers", page)[0] == "adp"


def test_a_careers_page_is_followed_to_its_job_search(monkeypatch):
    """A landing page with a 'Search jobs' button: the reader goes one step to where the jobs are."""
    website, asked = _site(monkeypatch, {
        "https://acme.example/careers": '<a href="/about">About</a> <a href="https://jobs.acme.example/search-jobs">Search jobs</a>',
        "https://jobs.acme.example/search-jobs": '<script type="application/ld+json">{"@type": "JobPosting", '
            '"title": "Frontend Developer", "url": "https://jobs.acme.example/job/123", "datePosted": "2026-11-28",'
            ' "jobLocation": {"address": {"addressLocality": "Vancouver"}}}</script>',
    })
    res = website.fetch_website("https://acme.example/careers")
    assert [j["title"] for j in res["jobs"]] == ["Frontend Developer"]
    assert "linked from the careers page" in res["note"]
    assert asked[:2] == ["https://acme.example/careers", "https://jobs.acme.example/search-jobs"]


def test_a_javascript_careers_page_uses_its_sitemap_and_names_its_system(monkeypatch):
    nav = " ".join(f'<a href="/careers/team-{i}-area-{i}">Team</a>' for i in range(4))  # job-like nav links
    website, asked = _site(monkeypatch, {
        "https://careers.bigco.example/us/en": f'<img src="https://cdn.phenompeople.com/x.png"> {nav}',
    })
    res = website.fetch_website("https://careers.bigco.example/us/en")
    assert "https://careers.bigco.example/sitemap.xml" in asked  # tried even with a few job-like links
    assert res["system"] == "Phenom" and "runs on Phenom" in res["note"]


def test_boards_and_pages_found_by_search_must_be_the_companys_own():
    """From a real lookup: each of these was attached to the wrong company before."""
    from jobwatcher.discovery import board_fits_company as fits, looks_like_company_site as site
    wrong = [("greenhouse", "doordashindia", "DoorDash"), ("rippling", "citadel-aviation", "Citadel"),
             ("workday", "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite", "Applied Systems"),
             ("workable", "onset", "Procore"), ("greenhouse", "hillel", "Simon Fraser University"),
             ("workday", "https://progleasing.wd5.myworkdayjobs.com/ProgLeasingCareers", "Progressive")]
    right = [("workday", "https://osv-chegg.wd5.myworkdayjobs.com/Chegg", "Chegg"), ("greenhouse", "datavant2", "Datavant"),
             ("workday", "https://levistraussandco.wd5.myworkdayjobs.com/External", "Levi Strauss"),
             ("ashby", "hims-and-hers", "Hims & Hers"), ("greenhouse", "animallogic", "Animal Logic Vancouver"),
             ("workday", "https://medtronic.wd1.myworkdayjobs.com/medtroniccareers", "Medtronic")]
    assert not any(fits(p, s, "", c) for p, s, c in wrong)
    assert all(fits(p, s, "", c) for p, s, c in right)
    assert not site("https://www.howies.com/employment.html", "Howie")
    assert not site("https://coinsquare.com/en-ca/learn/careers-how-to-break-into", "Coinsquare")
    assert not site("https://jobgether.com/", "Jobgether")
    assert site("https://careers.celestica.com/", "Celestica") and site("https://www.helcim.com/careers/", "Helcim")


def test_open_list_skips_demo_and_test_boards():
    from jobwatcher.openlists import TEST_BOARD
    assert TEST_BOARD.search("blankexampleinstance") and TEST_BOARD.search("acme-sandbox") and TEST_BOARD.search("test")
    assert not any(TEST_BOARD.search(s) for s in ("contest", "latest", "attestiv", "demofy"))


# ----------------------------------------------------------------- best matches first
def _ranker(**ranking):
    from jobwatcher.config import DEFAULTS
    from jobwatcher.ranking import Ranker
    cfg = json.loads(json.dumps(DEFAULTS))
    cfg["ranking"].update(ranking)
    cfg["years_experience"], cfg["years_over_ok"] = 5, 1
    return Ranker(cfg)


def test_front_end_jobs_rank_above_senior_back_end_ones_with_reasons():
    r = _ranker()
    first_region = jw.DEFAULTS["regions"][0]["name"]
    front = {"title": "Frontend Developer", "level": "Unlabelled", "region": first_region, "company": "Acme"}
    back = {"title": "Senior Backend Engineer, Platform", "level": "Senior/Lead", "region": "Somewhere", "company": "Beta"}
    sig_front = {"years": 3, "rank": r.read_text("We use React and TypeScript. 3+ years of experience.")}
    sig_back = {"years": 8, "rank": r.read_text("Go and Kubernetes. 8+ years of experience.")}
    a, b = r.score(front, sig_front), r.score(back, sig_back)
    assert a["score"] > 0 > b["score"]
    texts = [t for t, _ in a["reasons"]]
    assert "Frontend in the title" in texts and any(t.startswith("mentions React") for t in texts)
    assert ["Senior or Lead role", -3.0] in b["reasons"] and ["asks 8+ years", -2.0] in b["reasons"]
    assert abs(a["reasons"][0][1]) >= abs(a["reasons"][-1][1])  # biggest reasons first


def test_recruiting_agencies_are_marked_down():
    r = _ranker()
    job = {"title": "Web Developer", "company": "True Talent Solutions Partners"}
    assert ["posted by a recruiting agency", -2.0] in r.score(job, {})["reasons"]
    plain = {"title": "Web Developer", "company": "Acme"}
    sig = {"rank": r.read_text("We are hiring on behalf of our client, a fintech.")}
    assert ["posted by a recruiting agency", -2.0] in r.score(plain, sig)["reasons"]


def test_your_applied_and_skipped_choices_move_similar_jobs():
    r = _ranker()
    jobs = [{"key": "1", "company": "Nimbus", "title": "Growth Engineer", "status": "Applied"},
            {"key": "2", "company": "Nimbus", "title": "Growth Engineer, Web", "status": "Applied"},
            {"key": "3", "company": "Stormco", "title": "Billing Engineer", "status": "Skipped"},
            {"key": "4", "company": "Stormco", "title": "Billing Engineer II", "status": "Skipped"}]
    w = r.learned(jobs, lambda j: [])
    assert w["company:nimbus"] > 0 > w["company:stormco"] and w["title:growth"] > 0
    assert not any(t.startswith(("region:", "level:")) for t in w)  # place and level have their own rules
    up = r.score({"title": "Growth Engineer", "company": "Nimbus"}, {}, None, w)
    down = r.score({"title": "Billing Engineer", "company": "Stormco"}, {}, None, w)
    assert up["score"] > 0 > down["score"]
    assert any("like jobs you applied to" in t for t, _ in up["reasons"])
    assert _ranker(learn_from_choices=False).learned(jobs, lambda j: []) == {}


def test_the_same_job_posted_several_times_shows_once():
    from jobwatcher.ranking import same_job_groups
    jobs = [{"key": "a", "company": "Cog", "title": "Java Full Stack Engineer", "open": True, "found": "2026-12-01"},
            {"key": "b", "company": "Cog", "title": "Java Full Stack Engineer (Toronto)", "open": True, "found": "2026-12-02"},
            {"key": "c", "company": "Cog", "title": "Java Full Stack Engineer", "open": True, "found": "2026-12-03",
             "status": "Applied"},
            {"key": "d", "company": "Cog", "title": "Data Engineer", "open": True}]
    groups = same_job_groups(jobs, {})
    assert groups["a"] == groups["b"] == groups["c"] == ("c", 2)  # the one you applied to leads
    assert "d" not in groups


def test_years_under_a_preferred_heading_dont_count():
    from jobwatcher.signals import years_required as y
    assert y("Minimum qualifications:\n- 3+ years of experience with React\n"
             "Preferred qualifications\n- 8+ years of experience leading teams") == 3
    assert y("NICE TO HAVES:\n - 10+ years of experience\nRESPONSIBILITIES:\n - 4 years of experience") == 4
    # a bullet that starts with "Experience" isn't a heading, so the wish list goes on
    assert y("Preferred qualifications\n- 8+ years of experience\nExperience with GraphQL\n- 9 years of experience") is None
    assert y("We'd love to hear from you if you have:\n- 2+ years of experience") == 2


def test_two_companies_on_one_board_keep_it_under_one_name():
    from jobwatcher.runner import board_owners, same_board
    nvidia, applied = {"company": "NVIDIA", "region": "California"}, {"company": "Applied Systems", "region": "Remote"}
    ubc, ubc_found = ({"company": "University of British Columbia", "region": "Vancouver / BC"},
                      {"company": "Ubc", "region": "Found by search"})
    readers = {same_board("workday", "nvidia/wd5/NVIDIAExternalCareerSite"): [applied, nvidia],
               same_board("workday", "ubc/wd10/ubcstaffjobs"): [ubc_found, ubc],
               same_board("greenhouse", "spacex"): [{"company": "xAI", "region": "California"},
                                                    {"company": "SpaceX", "region": "California"}],
               same_board("lever", "solo"): [{"company": "Solo", "region": "X"}]}
    owners = board_owners(readers)
    assert owners[same_board("workday", "nvidia/wd5/x")] == "NVIDIA"  # its name is the board's
    assert owners[same_board("workday", "ubc/wd10/other")] == "University of British Columbia"  # yours, not a run's
    assert owners[same_board("greenhouse", "spacex")] == "SpaceX"
    assert same_board("lever", "solo") not in owners
    # Workday sites of one tenant are one board
    assert same_board("workday", "snapchat/wd1/snap") == same_board("workday", "snapchat/wd1/sourced")


def test_search_skips_recruiting_agencies_and_other_sites_of_a_watched_workday_tenant():
    state, rows = {"resolved": {}, "companies": {}}, [
        {"company": "Snap", "board": "workday", "slug": "snapchat/wd1/snap", "region": "Seattle"}]
    found = [("ashby", "true-talent-solutions-partners", "", "u"), ("workday", "snapchat/wd1/sourced", "", "u"),
             ("lever", "zeta", "", "u")]
    added, _ = jw.merge_found_boards(state, rows, found, "2026-12-09")
    assert [r["slug"] for r in added] == ["zeta"]


def test_a_run_reads_a_shared_board_once_and_turns_off_far_away_companies(tmp_path, monkeypatch):
    from jobwatcher import runner
    from jobwatcher.filters import Rules
    from jobwatcher.store import PostingStore
    now = dt.datetime(2026, 12, 9, 12, tzinfo=dt.timezone.utc)
    cfg = jw.load_config()
    store, rules = PostingStore(tmp_path / "p.db"), Rules(cfg)
    reads = Counter()
    boards = {"SpaceX": ("greenhouse", "spacex", ["Vancouver, BC"]), "xAI": ("greenhouse", "spacex", ["Vancouver, BC"]),
              "Faraway": ("lever", "faraway", ["Lisbon, Portugal"])}

    def fake_board(row, *args):
        reads[row["company"]] += 1
        provider, slug, where = boards[row["company"]]
        posts = [{"key": f"{provider}:{slug}:1", "title": "Frontend Developer", "url": "u", "locations": where}]
        return {"row": row, "provider": provider, "res": {"slug": slug}, "postings": posts, "details": 0}
    monkeypatch.setattr(runner, "fetch_board", fake_board)
    rows = [{"company": "SpaceX", "region": "California", "board": "greenhouse", "slug": "spacex", "enabled": "yes"},
            {"company": "xAI", "region": "California", "board": "greenhouse", "slug": "spacex", "enabled": "yes"},
            {"company": "Faraway", "region": "Found by search", "board": "lever", "slug": "faraway", "enabled": "yes"}]
    state = {"companies": {}, "resolved": {}, "jobs": {"greenhouse:spacex:1": {"company": "xAI", "title": "Frontend Developer"}}}
    for run in range(3):
        runner.fetch_all(cfg, state, store, rows, rules, now + dt.timedelta(hours=run), dt.timedelta(days=1), None, False)
    got = state["companies"]
    assert got["SpaceX"]["result"] == "OK" and got["xAI"]["result"] == "SAME BOARD" and got["xAI"]["owner"] == "SpaceX"
    assert reads["xAI"] == 1 and reads["SpaceX"] == 3  # after the first run it isn't read again
    assert state["jobs"]["greenhouse:spacex:1"]["company"] == "SpaceX"
    far = {r["company"]: r for r in rows}["Faraway"]
    assert far["enabled"] == "no" and "no jobs in your places in 3 runs" in far["notes"]
    store.close()


def test_opening_a_posting_is_logged_and_counts_a_little_as_interest(tmp_path):
    from jobwatcher.tracked import log_open, open_counts, opens_report
    cfg = {"postings_db": str(tmp_path / "p.db")}
    now = dt.datetime(2026, 12, 9, 20, tzinfo=dt.timezone.utc)
    log_open(cfg, "gh:a:1", "matches", "Acme", "Frontend Developer", now)
    log_open(cfg, "gh:a:1", "job details", "Acme", "Frontend Developer", now + dt.timedelta(minutes=5))
    log_open(cfg, "gh:b:2", "all postings", "Beta", "Web Developer", now - dt.timedelta(days=40))
    counts = open_counts(cfg)
    assert counts["gh:a:1"][0] == 2 and counts["gh:b:2"][0] == 1
    report = opens_report(cfg, days=30, now=now + dt.timedelta(hours=1))
    assert report["opens"] == 2 and report["postings"] == 1 and report["by_place"] == {"matches": 1, "job details": 1}
    # half an application's worth: it takes four opened jobs at one company to count as two choices
    r = _ranker()
    jobs = [{"key": str(i), "company": "Nimbus", "title": f"Role {i}"} for i in range(4)]
    assert r.learned(jobs, lambda j: [], opened=set()) == {}
    assert "company:nimbus" not in r.learned(jobs, lambda j: [], opened={"0", "1"})
    assert r.learned(jobs, lambda j: [], opened={"0", "1", "2", "3"})["company:nimbus"] > 0


def test_saved_postings_keep_a_week_of_detail_and_never_come_back_as_new(tmp_path):
    from jobwatcher.store import PostingStore
    now = dt.datetime(2026, 12, 9, 12, tzinfo=dt.timezone.utc)
    old, recent = now - dt.timedelta(days=20), now - dt.timedelta(days=2)
    store = PostingStore(tmp_path / "p.db")
    post = lambda k: {"key": k, "title": "Dev", "url": "u", "locations": [], "text": "React " * 50}  # noqa: E731
    store.save_board("greenhouse:a", "A", "greenhouse", [post("a:1"), post("a:2"), post("a:3"), post("a:9")], old,
                     complete=True, first_time=False)
    store.save_board("greenhouse:a", "A", "greenhouse", [post("a:1"), post("a:3"), post("a:9")], old + dt.timedelta(days=1),
                     complete=True, first_time=False)  # a:2 taken down 19 days ago
    store.save_board("greenhouse:a", "A", "greenhouse", [post("a:1"), post("a:9"), post("a:4")], recent,
                     complete=True, first_time=False)  # a:3 taken down 2 days ago; a:4 is new
    gone, dropped = store.prune(7, keep_keys={"a:9"}, now=now)
    keys = {r["key"]: r for r in store.db.execute("SELECT key, open, text IS NOT NULL AS has_text FROM postings")}
    assert "a:2" not in keys and "a:3" in keys and gone == 1  # taken down lately: kept for now
    assert not keys["a:1"]["has_text"] and keys["a:4"]["has_text"] and keys["a:9"]["has_text"]  # a:9 is in your tracker
    # the old posting is still known, so reading the board again doesn't count it as new
    assert store.save_board("greenhouse:a", "A", "greenhouse", [post("a:1"), post("a:4")], now,
                            complete=True, first_time=False) == 0
    # and its description, sent again with the list, isn't saved again
    assert store.text_of("a:1") is None and store.text_of("a:4")
    assert store.prune(0, now=now) == (0, 0)  # 0 keeps everything
    store.close()


def test_each_search_is_measured_from_companies_added_to_jobs_applied_for():
    from jobwatcher.discovery import score_searches, search_funnel
    now = dt.datetime(2026, 12, 9, 12, tzinfo=dt.timezone.utc)
    state = {"search": {}}
    hits = [{"outcome": "added", "company": "Nimbus"}, {"outcome": "added", "company": "Gone Co"},
            {"outcome": "added", "company": "Unread Co"}, {"outcome": "watched"}]
    score_searches(state, [{"query": "q", "queries": 3, "results": hits, "boards": 3}], [], now)
    score = state["search"]["scores"]["q"]
    assert score["queries"] == 3 and score["new"] == 3
    rows = [{"company": "Nimbus", "enabled": "yes"}, {"company": "Unread Co", "enabled": "yes"},
            {"company": "Gone Co", "enabled": "no"}]
    companies = {"Nimbus": {"result": "OK"}, "Unread Co": {"result": "NO JOBS READ"}, "Gone Co": {"result": "OK"}}
    jobs = {"1": {"key": "1", "company": "Nimbus", "open": True, "found": "2026-12-08", "status": "Applied"},
            "2": {"key": "2", "company": "Nimbus", "open": True, "found": "2026-12-09"},
            "3": {"key": "3", "company": "Nimbus", "open": False, "found": "2026-12-01"},
            "4": {"key": "4", "company": "Elsewhere", "open": True}}
    ranks = {"1": {"score": 8}, "2": {"score": 2}, "3": {"score": 5}}
    got = search_funnel(score, jobs, ranks, {"2": (1, "x")}, companies, rows)
    assert got == {"readable": 1, "matches": 3, "open_matches": 2, "good": 2, "opened": 1, "applied": 1,
                   "last_match": "2026-12-09"}
    assert search_funnel({"companies": []}, jobs, ranks, {}, companies, rows)["matches"] == 0


def test_analytics_counts_matches_choices_runs_and_boards():
    from jobwatcher import analytics
    now = dt.datetime(2026, 12, 9, 18, tzinfo=dt.timezone.utc)
    jobs = {"a": {"key": "a", "company": "Acme", "title": "Frontend Dev", "region": "Canada - BC", "level": "Mid",
                  "open": True, "found": "2026-12-09T15:00:00+00:00", "status": "Applied"},
            "a2": {"key": "a2", "company": "Acme", "title": "Frontend Dev", "region": "Canada - BC", "level": "Mid",
                   "open": True, "found": "2026-12-09T15:00:00+00:00"},  # a repeat of a: counted once
            "b": {"key": "b", "company": "Beta", "title": "Platform Eng", "region": "California", "level": "Senior/Lead",
                  "open": True, "found": "2026-12-08T15:00:00+00:00"},
            "c": {"key": "c", "company": "Gamma", "title": "Web Dev", "region": "Seattle", "open": False,
                  "found": "2026-10-01T15:00:00+00:00", "status": "Interviewing"}}
    ranks = {"a": {"score": 9}, "a2": {"score": 1}, "b": {"score": -2}, "c": {"score": 5}}
    rows = [{"company": "Acme"}, {"company": "Beta", "region": "Found by search"}, {"company": "Gamma", "enabled": "no"}]
    runs = [{"started": "2026-12-09T10:00:00+00:00", "status": "finished", "label": "Checked every company",
             "summary": {"minutes": 21.5, "new_postings": 900, "new_matches": ["x", "y"], "boards_read": 100,
                         "boards_paused": 7, "requests": 400}},
            {"started": "2026-12-09T09:00:00+00:00", "status": "finished", "summary": {"offline": True}}]
    got = analytics.build(jobs, ranks, [("b", "2026-12-09T16:00:00+00:00")], {"2026-12-09": 900}, runs,
                          {"Acme": {"result": "OK"}, "Beta": {"result": "RETRY"}}, rows, now=now, days=14)
    assert got["totals"] == {"open_matches": 2, "good": 1, "opened": 1, "applied": 2, "watched": 2}
    assert got["matches_by_day"][-1]["value"] == 1 and got["matches_by_day"][-1]["good"] == 1
    assert {b["label"]: b["value"] for b in got["quality"]} == {"Strong": 1, "Good": 0, "Fair": 0, "Weak": 1}
    assert {b["label"]: (b["value"], b["good"]) for b in got["sources"]} == {
        "Your list": (1, 1), "Web search": (1, 0), "Open company list": (0, 0)}
    assert [(b["label"], b["value"]) for b in got["funnel"]] == [
        ("Matches", 3), ("Opened", 1), ("Applied", 2), ("Interviewing", 1), ("Offer", 0)]
    assert len(got["runs"]) == 1 and got["runs"][0]["new_matches"] == 2 and got["runs"][0]["paused"] == 7
    assert {b["label"]: b["value"] for b in got["results"]} == {"Read": 1, "Paused, read next run": 1}
    assert got["postings_by_day"][-1]["value"] == 900 and len(got["days"]) == 14
