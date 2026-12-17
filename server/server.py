"""Work Clock local server: http://localhost:3004. Normally started by Work Clock.app."""
import argparse, json, mimetypes, os, sys, threading, time, traceback
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import core, daily_note, db

HERE = os.path.dirname(os.path.abspath(__file__))
env = os.environ.get
ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int, default=int(env("WORKCLOCK_PORT", 3004)))
ap.add_argument("--db", default=env("WORKCLOCK_DB", os.path.expanduser("~/Library/Application Support/Work Clock/clock.db")))
ap.add_argument("--vault", default=env("WORKCLOCK_VAULT", os.path.expanduser("~/Desktop/AI Agents")))
ap.add_argument("--web", default=env("WORKCLOCK_WEB", os.path.join(HERE, "..", "web", "dist")))
ap.add_argument("--clock-offset", type=int, default=int(env("WORKCLOCK_OFFSET", 0)), help="seconds, for testing")
ap.add_argument("--child", action="store_true", help="exit when the parent app goes away")
args = ap.parse_args()

WEB = os.path.realpath(args.web)
HOSTS = {"localhost:%d" % args.port, "127.0.0.1:%d" % args.port}
lock = threading.Lock()
conn = db.connect(args.db)


def now():
    return int(time.time()) + args.clock_offset


def close_days():
    """Call with the lock held."""
    closed = core.finalize(conn, now())
    conn.commit()
    if closed:
        try:
            db.backup(conn, args.db, core.day_of(now()))
        except Exception:
            traceback.print_exc()


def write_notes():
    """File work stays outside the lock: macOS may hold it while asking for Desktop access."""
    with lock:
        days = [r["day"] for r in conn.execute("SELECT day FROM note_queue ORDER BY day")]
    for day in days:
        with lock:
            conn.execute("DELETE FROM note_queue WHERE day=?", (day,))
            conn.commit()
            summary = core.day_summary(conn, date.fromisoformat(day), now())
            names = {k["id"]: k["name"] for k in core.categories(conn)}
        error = ""
        try:
            daily_note.write(args.vault, summary, names)
        except Exception as e:
            error = note_problem(e, "write the daily note for %s" % day)
        with lock:
            if error:
                conn.execute("INSERT OR IGNORE INTO note_queue VALUES (?)", (day,))
            db.set_meta(conn, "note_error", error)
            conn.commit()
        if error:
            return


def note_problem(e, what):
    if isinstance(e, PermissionError):
        return ("macOS is blocking the daily note. Turn on Desktop Folder for Work Clock in "
                "System Settings > Privacy & Security > Files & Folders.")
    return "Could not %s: %s" % (what, e)


def check_vault():
    """Touch the vault at launch so macOS asks for Desktop access now, not at midnight."""
    error = ""
    try:
        os.listdir(args.vault)
    except Exception as e:
        error = note_problem(e, "open the vault for daily notes")
    with lock:
        db.set_meta(conn, "note_error", error)
        conn.commit()


def ticker():
    check_vault()
    while True:
        try:
            if args.child and os.getppid() == 1:
                os._exit(0)
            time.tzset()  # notice a time zone change
            with lock:
                close_days()
            write_notes()
        except Exception:
            traceback.print_exc()
        time.sleep(5)


def act(path, b):
    t = now()
    if path == "/api/start":
        core.start(conn, b.get("category_id"), b.get("note"), t)
    elif path == "/api/stop":
        core.stop(conn, t)
    elif path == "/api/switch":
        core.switch(conn, b.get("category_id"), b.get("note"), t)
    elif path == "/api/session/add":
        core.add(conn, b.get("category_id"), b.get("note"), int(b["start"]), b.get("end") and int(b["end"]), t)
    elif path == "/api/session/update":
        changes = {k: b[k] for k in ("category_id", "note", "start", "end") if k in b}
        for k in ("start", "end"):
            if changes.get(k) is not None:
                changes[k] = int(changes[k])
        core.update(conn, b["id"], changes, t)
    elif path == "/api/session/delete":
        core.delete(conn, b["id"], t)
    elif path == "/api/session/restore":
        core.restore(conn, b["id"], t)
    elif path == "/api/category":
        core.save_category(conn, b)
    elif path == "/api/recap/dismiss":
        conn.execute("UPDATE recaps SET dismissed=1 WHERE day<=?", (b["day"],))
    elif path == "/api/notified":
        conn.execute("UPDATE recaps SET notified=1 WHERE day<=?", (b["day"],))
    else:
        return False
    return True


class Handler(BaseHTTPRequestHandler):
    def send(self, code, data, ctype="application/json", cache=False):
        raw = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "max-age=31536000" if cache else "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def allowed(self):
        """Only this machine's own dashboard may talk to the server, not other websites."""
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in HOSTS and (not origin or urlparse(origin).netloc in HOSTS)

    def do_GET(self):
        if not self.allowed():
            return self.send(403, {"error": "Not allowed"})
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if url.path.startswith("/api/"):
                with lock:
                    close_days()
                    if url.path == "/api/state":
                        out = core.state(conn, now())
                    elif url.path == "/api/history":
                        out = core.history(conn, now(), date.fromisoformat(q["before"]) if q.get("before") else None)
                    elif url.path == "/api/insights":
                        out = core.insights(conn, now(), int(q["days"]) if q.get("days") else None)
                    else:
                        return self.send(404, {"error": "Not found"})
                return self.send(200, out)
        except Exception as e:
            traceback.print_exc()
            return self.send(500, {"error": repr(e)})
        full = os.path.realpath(os.path.join(WEB, url.path.lstrip("/") or "index.html"))
        if not full.startswith(WEB + os.sep) or not os.path.isfile(full):
            full = os.path.join(WEB, "index.html")
        if not os.path.isfile(full):
            return self.send(503, b"Dashboard not built. Run build.sh", "text/plain")
        with open(full, "rb") as f:
            self.send(200, f.read(), mimetypes.guess_type(full)[0] or "application/octet-stream", "/assets/" in full)

    def do_POST(self):
        if not self.allowed() or "application/json" not in self.headers.get("Content-Type", ""):
            return self.send(403, {"error": "Not allowed"})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            with lock:
                close_days()
                try:
                    if not act(self.path, body):
                        return self.send(404, {"error": "Not found"})
                    conn.commit()
                except BaseException:
                    conn.rollback()
                    raise
                out = core.state(conn, now())
            self.send(200, out)
        except core.ClockError as e:
            self.send(400, {"error": str(e)})
        except (KeyError, ValueError, TypeError) as e:
            self.send(400, {"error": "Bad request: %r" % e})
        except Exception as e:
            traceback.print_exc()
            self.send(500, {"error": repr(e)})

    def log_message(self, *a):
        pass


class Server(ThreadingHTTPServer):
    daemon_threads = True


if __name__ == "__main__":
    httpd = Server(("127.0.0.1", args.port), Handler)
    threading.Thread(target=ticker, daemon=True).start()
    print("Work Clock on http://localhost:%d" % args.port, flush=True)
    httpd.serve_forever()
