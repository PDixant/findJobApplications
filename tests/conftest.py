"""Every test runs against a throwaway Pathfinder folder, never your real one.
JOBWATCHER_HOME has to be set before jobwatcher is imported, so it happens here."""
import os
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOME = Path(tempfile.mkdtemp(prefix="jobwatcher-test-"))
os.environ["JOBWATCHER_HOME"] = str(HOME)
os.environ["PATHFINDER_ALLOW_PRIVATE_SITES"] = "1"  # the fake careers sites run on this computer
for key in ("SERPER_API_KEY", "BRAVE_API_KEY", "SERPAPI_API_KEY", "HUNTER_API_KEY",
            "GMAIL_ADDRESS", "GMAIL_APP_PASSWORD", "ANTHROPIC_API_KEY"):
    os.environ.pop(key, None)
sys.path.insert(0, str(ROOT))

# The shipped settings, made fast for tests: no pause between requests to the local test sites.
config = (ROOT / "config.toml").read_text(encoding="utf-8")
config = config.replace("# website_seconds_between_requests = 1.0", "website_seconds_between_requests = 0.0")
config = config.replace('companies_file = "my_companies.csv"', 'companies_file = "companies.csv"')
# The open company list and the job feeds live on the internet; their own tests use fake responses.
config = config.replace("[explore]\n", "[explore]\nenabled = false\n", 1)
config = config.replace("[feeds]\n", "[feeds]\nadzuna = false\njobicy = false\nweworkremotely = false\n"
                                      "hackernews = false\n", 1)
(HOME / "my_settings.toml").write_text(config, encoding="utf-8")  # your own settings file
for name in ("about_me.example.md",):
    shutil.copy(ROOT / name, HOME / name)
