"""The local store of every posting from every board (postings.db)."""
from __future__ import annotations

from .base import *  # noqa: F401,F403


def _aware(stamp):
    """A saved time as a UTC-aware datetime (older rows may lack the offset)."""
    try:
        t = dt.datetime.fromisoformat(stamp) if stamp else None
    except ValueError:
        return None
    return t.replace(tzinfo=dt.timezone.utc) if t and t.tzinfo is None else t


# ----------------------------------------------------------------- local postings store
class PostingStore:
    """Every posting from every board, kept locally in SQLite. Filtering reads from here,
    so changing your rules or re-running the filters never touches the job boards."""

    def __init__(self, path, keep_days=7):
        self.keep_days = keep_days  # descriptions are kept for postings first seen within this many days
        self.db = sqlite3.connect(path, timeout=30)  # the app may be saving an edit
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS postings (
                key TEXT PRIMARY KEY, board TEXT, company TEXT, provider TEXT, title TEXT,
                locations TEXT, url TEXT, posted TEXT, first_seen TEXT, last_seen TEXT,
                closed TEXT, open INTEGER, baseline INTEGER, text BLOB);
            CREATE INDEX IF NOT EXISTS postings_board ON postings(board);
            CREATE INDEX IF NOT EXISTS postings_open ON postings(open);""")

    def keys_with_text(self):
        return {r[0] for r in self.db.execute("SELECT key FROM postings WHERE text IS NOT NULL")}

    def boards(self):
        return {r[0] for r in self.db.execute("SELECT DISTINCT board FROM postings")}

    def save_board(self, board, company, provider, postings, now, complete, first_time):
        stamp = now.isoformat()
        existing = {r["key"]: r for r in self.db.execute(
            "SELECT key, locations, first_seen, text IS NOT NULL AS has_text FROM postings WHERE board = ?", (board,))}
        # A board that sends descriptions with its list sends them on every read: a posting older
        # than the window doesn't get its trimmed description saved again.
        cutoff = (now - dt.timedelta(days=self.keep_days)).isoformat() if self.keep_days and self.keep_days > 0 else ""
        new = 0
        for p in postings:
            locations = json.dumps(p.get("locations") or [])
            posted = p["posted"].isoformat() if p.get("posted") else None
            old = existing.get(p["key"])
            text = None
            if p.get("text") is not None and not (old and (old["has_text"] or (cutoff and (old["first_seen"] or "") < cutoff))):
                text = zlib.compress(p["text"][:50000].encode("utf-8"))
            if old:
                if not p.get("locations"):
                    locations = old["locations"]  # keep locations learned from a detail page
                self.db.execute(
                    "UPDATE postings SET company=?, provider=?, title=?, locations=?, url=?,"
                    " posted=COALESCE(posted, ?), last_seen=?, open=1, closed=NULL,"
                    " text=COALESCE(text, ?) WHERE key=?",
                    (company, provider, p["title"], locations, p["url"], posted, stamp, text, p["key"]))
            else:
                new += 1
                self.db.execute(
                    "INSERT OR REPLACE INTO postings (key, board, company, provider, title, locations, url,"
                    " posted, first_seen, last_seen, open, baseline, text) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)",
                    (p["key"], board, company, provider, p["title"], locations, p["url"], posted,
                     stamp, stamp, 1 if first_time else 0, text))
        if complete:  # a full list proves anything missing from it was taken down
            self.db.execute("UPDATE postings SET open=0, closed=? WHERE board=? AND open=1 AND last_seen<?",
                            (stamp, board, stamp))
        self.db.commit()
        return new

    def open_postings(self):
        return self.db.execute(
            "SELECT key, board, company, provider, title, locations, url, posted, first_seen, baseline,"
            " text IS NOT NULL AS has_text FROM postings WHERE open=1").fetchall()

    def text_of(self, key):
        row = self.db.execute("SELECT text FROM postings WHERE key=?", (key,)).fetchone()
        return zlib.decompress(row[0]).decode("utf-8") if row and row[0] is not None else None

    def status_of(self, keys):
        found = {}
        keys = list(keys)
        for i in range(0, len(keys), 500):
            chunk = keys[i:i + 500]
            q = f"SELECT key, open FROM postings WHERE key IN ({','.join('?' * len(chunk))})"
            found.update({r["key"]: bool(r["open"]) for r in self.db.execute(q, chunk)})
        return found

    def counts(self):
        r = self.db.execute("SELECT COUNT(*), SUM(open) FROM postings").fetchone()
        return r[0] or 0, r[1] or 0

    def prune(self, keep_days, keep_keys=(), now=None):
        """Keep postings.db to about a week of detail. Postings taken down more than keep_days ago are
        deleted. Open postings first seen more than keep_days ago lose their saved description but
        keep their row, so the next read still knows them and they never come back as new. Jobs
        in your tracker keep everything. Returns (deleted, descriptions dropped)."""
        if not keep_days or keep_days <= 0:
            return 0, 0
        since = ((now or dt.datetime.now(dt.timezone.utc)) - dt.timedelta(days=keep_days)).isoformat()
        self.db.execute("CREATE TEMP TABLE IF NOT EXISTS keep (key TEXT PRIMARY KEY)")
        self.db.execute("DELETE FROM keep")
        self.db.executemany("INSERT OR IGNORE INTO keep (key) VALUES (?)", [(k,) for k in keep_keys])
        gone = self.db.execute("DELETE FROM postings WHERE open=0 AND closed IS NOT NULL AND closed < ?"
                               " AND key NOT IN (SELECT key FROM keep)", (since,)).rowcount
        dropped = self.db.execute("UPDATE postings SET text=NULL WHERE text IS NOT NULL AND first_seen < ?"
                                  " AND key NOT IN (SELECT key FROM keep)", (since,)).rowcount
        self.db.commit()
        return gone, dropped

    def free_share(self):
        """How much of the file is space freed by deletions: (share, megabytes)."""
        pages = self.db.execute("PRAGMA page_count").fetchone()[0] or 1
        free = self.db.execute("PRAGMA freelist_count").fetchone()[0]
        size = self.db.execute("PRAGMA page_size").fetchone()[0]
        return free / pages, free * size / 1e6

    def forget_providers(self, providers):
        """Delete every saved posting from these sources. Returns how many went."""
        marks = ",".join("?" * len(providers))
        n = self.db.execute(f"DELETE FROM postings WHERE provider IN ({marks})", tuple(providers)).rowcount
        self.db.commit()  # always: an open transaction would block edits made while a run goes
        return n

    def export_csv(self, path, tracked, hours=24, now=None):
        """The 'all postings' list for Excel: open postings first seen in the last `hours` hours
        (0 for every open posting), newest first. Each run rewrites it, so it never grows past a
        day's worth. Older postings stay in postings.db, which needs them to tell new from seen."""
        rows = self.db.execute(
            "SELECT first_seen, posted, company, title, locations, provider, url, key FROM postings"
            " WHERE open=1 ORDER BY COALESCE(posted, first_seen) DESC").fetchall()
        if hours:
            since = (now or dt.datetime.now(dt.timezone.utc)) - dt.timedelta(hours=hours)
            rows = [r for r in rows if _aware(r["first_seen"]) and _aware(r["first_seen"]) >= since]
        tmp = path.with_name(path.stem + ".saving.csv")
        try:
            with open(tmp, "w", newline="", encoding="utf-8-sig") as f:
                w = csv.writer(f)
                w.writerow(["First seen", "Posted", "Company", "Title", "Location", "Board",
                            "In your tracker", "Link"])
                for r in rows:
                    first, posted = to_local_naive(r["first_seen"]), to_local_naive(r["posted"])
                    w.writerow([f"{first:%Y-%m-%d %H:%M}" if first else "",
                                f"{posted:%Y-%m-%d}" if posted else "", r["company"], r["title"],
                                "; ".join(json.loads(r["locations"] or "[]")), r["provider"],
                                "yes" if r["key"] in tracked else "", r["url"]])
            replace_file(tmp, path)
        except PermissionError:
            log.warning("%s is open in another program; it will be updated next run.", path.name)
            tmp.unlink(missing_ok=True)

    def close(self):
        self.db.close()


__all__ = [n for n in list(globals()) if not n.startswith("__")]
