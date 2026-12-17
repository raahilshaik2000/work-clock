"""Work Clock rules. Every function takes a connection and `now` (epoch seconds), so tests control the clock."""
from datetime import date, datetime, timedelta
from statistics import median

import db

MIN_DAYS = 14        # completed days needed before naming a best window or day
MIN_STRETCHES = 4    # stretches needed inside a window before it can be named
JOIN_GAP = 60        # sessions this close together (a category switch) are one stretch of work
SNAP = 60            # edits that overlap a neighbour by less than this are snapped to its edge


class ClockError(Exception):
    """A request that breaks a rule. The message is shown to the user."""


# ---------- days ----------

def day_of(ts):
    return datetime.fromtimestamp(ts).date()


def day_start(d):
    return int(datetime(d.year, d.month, d.day).timestamp())


def day_bounds(d):
    return day_start(d), day_start(d + timedelta(days=1))


def days_between(a, b):
    return [a + timedelta(days=i) for i in range((b - a).days + 1)]


def split_days(start, end):
    """[(day, part_start, part_end)], cut at each local midnight."""
    out = []
    while start < end:
        d = day_of(start)
        cut = min(end, day_bounds(d)[1])
        out.append((d, start, cut))
        start = cut
    return out


def split_hours(start, end):
    """[(weekday, hour, seconds)], cut at each local hour."""
    out = []
    while start < end:
        t = datetime.fromtimestamp(start)
        cut = min(end, start + 3600 - t.minute * 60 - t.second)
        out.append((t.weekday(), t.hour, cut - start))
        start = cut
    return out


# ---------- reading ----------

def rows(c, since=None, until=None):
    q, a = "SELECT * FROM sessions WHERE deleted=0", []
    if since is not None:
        q += " AND (end IS NULL OR end > ?)"
        a.append(since)
    if until is not None:
        q += " AND start < ?"
        a.append(until)
    return c.execute(q + " ORDER BY start", a).fetchall()


def running(c):
    return c.execute("SELECT * FROM sessions WHERE end IS NULL AND deleted=0").fetchone()


def get(c, sid, deleted=0):
    r = c.execute("SELECT * FROM sessions WHERE id=? AND deleted=?", (sid, deleted)).fetchone()
    if not r:
        raise ClockError("That session no longer exists.")
    return r


def categories(c):
    return [dict(r) for r in c.execute("SELECT * FROM categories ORDER BY position, id")]


def day_summary(c, d, now):
    a, b = day_bounds(d)
    sessions, by = [], {}
    for r in rows(c, a, b):
        lo, hi = max(r["start"], a), min(r["end"] or now, b)
        secs = max(0, hi - lo)
        sessions.append({"id": r["id"], "category_id": r["category_id"], "note": r["note"], "start": r["start"],
                         "end": r["end"], "from": lo, "to": hi, "seconds": secs})
        by[r["category_id"]] = by.get(r["category_id"], 0) + secs
    return {"day": d.isoformat(), "from": a, "to": b, "total": sum(by.values()),
            "longest": max([s["seconds"] for s in sessions], default=0), "sessions": sessions,
            "by_category": [{"category_id": k, "seconds": v} for k, v in sorted(by.items(), key=lambda x: -x[1])]}


def history(c, now, before=None, limit=30):
    days = set()
    for r in rows(c):
        days.update(d for d, _, _ in split_days(r["start"], r["end"] or now))
    days = sorted((d for d in days if not before or d < before), reverse=True)
    return {"days": [day_summary(c, d, now) for d in days[:limit]], "more": len(days) > limit}


# ---------- changing sessions ----------

def _category(c, cid):
    if not c.execute("SELECT 1 FROM categories WHERE id=?", (cid,)).fetchone():
        raise ClockError("Pick a category first.")
    return cid


def _clean(note):
    return " ".join(str(note or "").split())[:300]


def _touch(c, now, *spans):
    """Queue the daily notes of finished days a change affects."""
    today = day_of(now)
    for start, end in spans:
        for d, _, _ in split_days(start, end or now):
            if d < today:
                c.execute("INSERT OR IGNORE INTO note_queue VALUES (?)", (d.isoformat(),))


def _clock(ts):
    return datetime.fromtimestamp(ts).strftime("%b %-d, %-I:%M %p")


def _fit(c, start, end, now, skip=None):
    """Validate a span against the clock and every other session. Returns it, snapped to neighbours."""
    if start > now or (end and end > now):
        raise ClockError("That time is in the future.")
    if end is not None and end <= start:
        raise ClockError("The end has to be after the start.")
    others = [r for r in rows(c) if r["id"] != skip]
    for r in others:
        if r["end"] and r["start"] < start < r["end"] and r["end"] - start < SNAP:
            start = r["end"]
        if end and r["start"] < end and start < r["start"] and end - r["start"] < SNAP:
            end = r["start"]
    if end is not None and end <= start:
        raise ClockError("That session is too short to save.")
    for r in others:
        if r["start"] < (end or float("inf")) and start < (r["end"] or float("inf")):
            raise ClockError("That overlaps the session from %s to %s." % (
                _clock(r["start"]), _clock(r["end"]) if r["end"] else "now (still running)"))
    return start, end


def start(c, cid, note, now):
    if running(c):
        raise ClockError("A timer is already running.")
    _category(c, cid)
    _fit(c, now, None, now)
    c.execute("INSERT INTO sessions (category_id, note, start) VALUES (?,?,?)", (cid, _clean(note), now))


def stop(c, now):
    r = running(c)
    if not r:
        raise ClockError("No timer is running.")
    if now <= r["start"]:  # started and stopped in the same second
        c.execute("UPDATE sessions SET deleted=1, end=start+1 WHERE id=?", (r["id"],))
    else:
        c.execute("UPDATE sessions SET end=? WHERE id=?", (now, r["id"]))


def switch(c, cid, note, now):
    _category(c, cid)
    r = running(c)
    if r and r["category_id"] == cid:
        return
    if r:
        stop(c, now)
    start(c, cid, note, now)


def add(c, cid, note, s, e, now):
    _category(c, cid)
    if e is None:
        raise ClockError("Add an end time.")
    s, e = _fit(c, s, e, now)
    c.execute("INSERT INTO sessions (category_id, note, start, end) VALUES (?,?,?,?)", (cid, _clean(note), s, e))
    _touch(c, now, (s, e))


def update(c, sid, changes, now):
    r = get(c, sid)
    cid = _category(c, changes.get("category_id", r["category_id"]))
    note = _clean(changes.get("note", r["note"]))
    s, e = changes.get("start", r["start"]), changes.get("end", r["end"])
    if r["end"] is not None and e is None:
        raise ClockError("Add an end time.")
    if (s, e) != (r["start"], r["end"]):
        s, e = _fit(c, s, e, now, skip=sid)
    c.execute("UPDATE sessions SET category_id=?, note=?, start=?, end=? WHERE id=?", (cid, note, s, e, sid))
    _touch(c, now, (r["start"], r["end"]), (s, e))


def delete(c, sid, now):
    r = get(c, sid)
    c.execute("UPDATE sessions SET deleted=1 WHERE id=?", (sid,))
    _touch(c, now, (r["start"], r["end"]))


def restore(c, sid, now):
    r = get(c, sid, deleted=1)
    _fit(c, r["start"], r["end"], now)
    c.execute("UPDATE sessions SET deleted=0 WHERE id=?", (sid,))
    _touch(c, now, (r["start"], r["end"]))


def save_category(c, body):
    name = _clean(body.get("name"))[:40]
    if "name" in body or not body.get("id"):
        if not name:
            raise ClockError("Give the category a name.")
        if c.execute("SELECT 1 FROM categories WHERE lower(name)=lower(?) AND id<>?",
                     (name, body.get("id") or 0)).fetchone():
            raise ClockError("You already have a category called %s." % name)
    if body.get("color") is not None and body["color"] not in range(1, 9):
        raise ClockError("Pick one of the eight colors.")
    if body.get("id"):
        _category(c, body["id"])
        if body.get("archived") and c.execute("SELECT COUNT(*) FROM categories WHERE archived=0 AND id<>?",
                                              (body["id"],)).fetchone()[0] == 0:
            raise ClockError("Keep at least one category active.")
        for k, v in (("name", name), ("color", body.get("color")), ("archived", body.get("archived"))):
            if k in body:
                c.execute("UPDATE categories SET %s=? WHERE id=?" % k, (int(v) if k != "name" else v, body["id"]))
        return
    used = [r["color"] for r in categories(c) if not r["archived"]]
    color = body.get("color") or min(range(1, 9), key=lambda i: (used.count(i), i))
    c.execute("INSERT INTO categories (name, color, position) SELECT ?, ?, COALESCE(MAX(position),0)+1 FROM categories",
              (name, color))


# ---------- midnight ----------

def finalize(c, now):
    """Close every finished day not closed yet. Returns True when a day was closed."""
    yesterday = day_of(now) - timedelta(days=1)
    through = db.get_meta(c, "finalized_through")
    if through is None:
        db.set_meta(c, "finalized_through", yesterday.isoformat())
        return False
    through = date.fromisoformat(through)
    if through >= yesterday:
        return False
    for d in days_between(through + timedelta(days=1), yesterday):
        if day_summary(c, d, now)["total"] > 0:
            c.execute("INSERT OR IGNORE INTO recaps (day) VALUES (?)", (d.isoformat(),))
            c.execute("INSERT OR IGNORE INTO note_queue VALUES (?)", (d.isoformat(),))
    db.set_meta(c, "finalized_through", yesterday.isoformat())
    return True


def _recaps(c, now, column):
    days = [r["day"] for r in c.execute("SELECT day FROM recaps WHERE %s=0 ORDER BY day" % column)]
    return [s for s in (day_summary(c, date.fromisoformat(d), now) for d in days) if s["total"] > 0]


def state(c, now):
    last = c.execute("SELECT category_id FROM sessions s JOIN categories k ON k.id=category_id "
                     "WHERE deleted=0 AND archived=0 ORDER BY start DESC LIMIT 1").fetchone()
    cats = categories(c)
    recent = [r["category_id"] for r in c.execute(
        "SELECT category_id, MAX(start) m FROM sessions WHERE deleted=0 GROUP BY category_id ORDER BY m DESC")]
    r = running(c)
    open_recaps = _recaps(c, now, "dismissed")
    return {"now": now, "running": dict(r) if r else None, "categories": cats, "recent": recent,
            "last_category": last["category_id"] if last else next(k["id"] for k in cats if not k["archived"]),
            "today": day_summary(c, day_of(now), now), "recap": open_recaps[-1] if open_recaps else None,
            "notify": [{"day": s["day"], "total": s["total"], "longest": s["longest"], "count": len(s["sessions"])}
                       for s in _recaps(c, now, "notified")],
            "note_error": db.get_meta(c, "note_error") or None}


# ---------- insights ----------

def stretches(sessions):
    """Finished sessions joined where one follows another within JOIN_GAP."""
    out = []
    for r in sessions:
        if r["end"] is None:
            if out and r["start"] - out[-1][1] <= JOIN_GAP:
                out.pop()  # still going, so its length is not known yet
            continue
        if out and r["start"] - out[-1][1] <= JOIN_GAP:
            out[-1][1] = r["end"]
        else:
            out.append([r["start"], r["end"]])
    return [(a, b) for a, b in out if b - a >= 60]


def insights(c, now, span=None):
    """Patterns over completed days. `span` limits how many days back to look."""
    today = day_of(now)
    yesterday = today - timedelta(days=1)
    every = rows(c)
    if not every:
        return {"empty": True}
    first = day_of(every[0]["start"])
    lo = max(first, today - timedelta(days=span)) if span else first
    days = days_between(lo, yesterday)
    a, b = day_start(lo), day_start(today)

    totals, week_cat = {}, {}
    for r in every:
        for d, x, y in split_days(r["start"], r["end"] or now):
            totals[d] = totals.get(d, 0) + y - x
            key = (d - timedelta(days=d.weekday()), r["category_id"])
            week_cat[key] = week_cat.get(key, 0) + y - x

    n_weekday = [sum(1 for d in days if d.weekday() == w) for w in range(7)]
    weekday = [{"weekday": w, "days": n_weekday[w], "average":
                sum(totals.get(d, 0) for d in days if d.weekday() == w) / n_weekday[w] if n_weekday[w] else 0}
               for w in range(7)]

    heat = [[0] * 24 for _ in range(7)]
    for r in every:
        s, e = max(r["start"], a), min(r["end"] or now, b)
        for w, h, secs in split_hours(s, e):
            heat[w][h] += secs
    heat = [[x / n_weekday[w] if n_weekday[w] else 0 for x in heat[w]] for w in range(7)]

    blocks, windows = {}, {}
    for s, e in stretches(every):
        if a <= s < b:
            t = datetime.fromtimestamp(s)
            blocks.setdefault(t.hour // 2 * 2, []).append(e - s)
            windows.setdefault((t.weekday(), t.hour // 2 * 2), []).append(e - s)
    by_start = [{"hour": h, "count": len(blocks.get(h, [])), "median": median(blocks[h]) if h in blocks else 0}
                for h in range(0, 24, 2)]

    def best(groups, shape):
        ok = [(median(v), len(v), k) for k, v in groups.items() if len(v) >= MIN_STRETCHES]
        if len(days) < MIN_DAYS or len(ok) < 2:  # "longest" needs something to be longer than
            return None
        m, n, k = max(ok)
        return dict(shape(k), median=m, count=n)

    week0 = today - timedelta(days=today.weekday())
    first_week = first - timedelta(days=first.weekday())
    weeks = [w for w in (week0 - timedelta(weeks=i) for i in range(7, -1, -1)) if w >= first_week]

    def trend(n):
        if first > today - timedelta(days=2 * n):
            return None
        tot = lambda x, y: sum(totals.get(today - timedelta(days=i), 0) for i in range(x, y + 1))
        return {"days": n, "now": tot(1, n), "before": tot(n + 1, 2 * n)}

    strongest = max(weekday, key=lambda x: x["average"]) if len(days) >= MIN_DAYS else None
    return {
        "empty": False, "first_day": first.isoformat(), "from": lo.isoformat(), "days": len(days),
        "min_days": MIN_DAYS, "min_stretches": MIN_STRETCHES, "stretches": sum(len(v) for v in blocks.values()),
        "best_window": best(windows, lambda k: {"weekday": k[0], "hour": k[1]}),
        "best_start": best(blocks, lambda k: {"hour": k}),
        "strongest_day": strongest if strongest and strongest["average"] > 0 else None,
        "weekday": weekday, "heatmap": heat, "by_start": by_start,
        "weekly": [{"week": w.isoformat(), "current": w == week0,
                    "by_category": {str(k): v for (x, k), v in week_cat.items() if x == w}} for w in weeks],
        "daily": [{"day": d.isoformat(), "seconds": totals.get(d, 0)}
                  for d in days_between(max(first, today - timedelta(days=29)), today)],
        "trend": [t for t in (trend(7), trend(28)) if t],
    }
