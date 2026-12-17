"""SQLite storage for Work Clock. Timestamps are whole UTC epoch seconds; a running session has end NULL."""
import glob, os, sqlite3

SCHEMA = """
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, color INTEGER NOT NULL,
  position INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES categories(id),
  note TEXT NOT NULL DEFAULT '', start INTEGER NOT NULL, end INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0, CHECK (end IS NULL OR end > start));
CREATE INDEX IF NOT EXISTS sessions_start ON sessions(start);
CREATE UNIQUE INDEX IF NOT EXISTS one_running ON sessions((1)) WHERE end IS NULL AND deleted = 0;
CREATE TABLE IF NOT EXISTS recaps (
  day TEXT PRIMARY KEY, notified INTEGER NOT NULL DEFAULT 0, dismissed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS note_queue (day TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
"""
DEFAULT_CATEGORIES = ["Work", "Side projects", "School", "Personal"]


def connect(path):
    if path != ":memory:":
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    c = sqlite3.connect(path, check_same_thread=False)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    c.executescript(SCHEMA)
    if not c.execute("SELECT 1 FROM categories").fetchone():
        c.executemany("INSERT INTO categories (name, color, position) VALUES (?,?,?)",
                      [(n, i + 1, i) for i, n in enumerate(DEFAULT_CATEGORIES)])
    c.commit()
    return c


def get_meta(c, key, default=None):
    r = c.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return r["value"] if r else default


def set_meta(c, key, value):
    c.execute("INSERT INTO meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))


def backup(c, db_path, day, keep=30):
    folder = os.path.join(os.path.dirname(os.path.abspath(db_path)), "backups")
    os.makedirs(folder, exist_ok=True)
    out = os.path.join(folder, "clock-%s.db" % day)
    dest = sqlite3.connect(out)
    with dest:
        c.backup(dest)
    dest.close()
    for old in sorted(glob.glob(os.path.join(folder, "clock-????-??-??.db")))[:-keep]:
        os.remove(old)
    return out
