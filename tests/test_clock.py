"""Run: /usr/bin/python3 -m unittest discover -s tests"""
import os, shutil, sys, tempfile, time, unittest
from datetime import date, datetime

os.environ["TZ"] = "America/Chicago"
time.tzset()
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "server"))
import core, daily_note, db

H = 3600


def ts(s):
    return int(datetime.strptime(s, "%Y-%m-%d %H:%M").timestamp())


class Base(unittest.TestCase):
    def setUp(self):
        self.c = db.connect(":memory:")

    def total(self, day, now):
        return core.day_summary(self.c, date.fromisoformat(day), ts(now))["total"]

    def add(self, a, b, cat=1, now="2027-12-31 00:00"):
        core.add(self.c, cat, "", ts(a), ts(b), ts(now))

    def queue(self):
        return [r["day"] for r in self.c.execute("SELECT day FROM note_queue ORDER BY day")]


class Timer(Base):
    def test_start_stop(self):
        core.start(self.c, 1, "  hi  there ", ts("2026-12-16 09:00"))
        core.stop(self.c, ts("2026-12-16 10:30"))
        self.assertEqual(self.total("2026-12-16", "2026-12-16 12:00"), 5400)
        self.assertEqual(core.rows(self.c)[0]["note"], "hi there")

    def test_double_start_and_stop(self):
        core.start(self.c, 1, "", 1000)
        with self.assertRaises(core.ClockError):
            core.start(self.c, 2, "", 1001)
        with self.assertRaises(Exception):  # the database refuses too
            self.c.execute("INSERT INTO sessions (category_id, start) VALUES (1, 5)")
        core.stop(self.c, 2000)
        with self.assertRaises(core.ClockError):
            core.stop(self.c, 2001)

    def test_switch_is_seamless(self):
        core.start(self.c, 1, "", 1000)
        core.switch(self.c, 2, "", 2000)
        core.switch(self.c, 2, "", 2500)
        a, b = core.rows(self.c)
        self.assertEqual((a["end"], b["start"], b["end"]), (2000, 2000, None))

    def test_same_second_stop_leaves_nothing(self):
        core.start(self.c, 1, "", 1000)
        core.stop(self.c, 1000)
        self.assertEqual(core.rows(self.c), [])


class Midnight(Base):
    def test_split(self):
        self.add("2026-12-16 23:00", "2026-12-17 01:30")
        self.assertEqual(self.total("2026-12-16", "2026-12-17 09:00"), H)
        self.assertEqual(self.total("2026-12-17", "2026-12-17 09:00"), 5400)

    def test_running_across_midnight(self):
        core.finalize(self.c, ts("2026-12-16 12:00"))
        core.start(self.c, 1, "", ts("2026-12-16 22:00"))
        self.assertFalse(core.finalize(self.c, ts("2026-12-16 23:59")))
        self.assertTrue(core.finalize(self.c, ts("2026-12-17 00:00") + 1))
        s = core.state(self.c, ts("2026-12-17 00:30"))
        self.assertIsNotNone(s["running"])
        self.assertEqual(s["recap"]["total"], 2 * H)
        self.assertEqual(s["today"]["total"], 1800)

    def test_multi_day(self):
        self.add("2026-12-14 20:00", "2026-12-17 02:00")
        got = [self.total("2026-12-%d" % d, "2026-12-18 00:00") / H for d in (14, 15, 16, 17)]
        self.assertEqual(got, [4, 24, 24, 2])

    def test_clock_changes(self):
        self.add("2026-03-08 00:00", "2026-03-09 00:00")  # spring forward
        self.add("2026-11-01 00:00", "2026-11-02 00:00")  # fall back
        self.assertEqual(self.total("2026-03-08", "2026-12-01 00:00"), 23 * H)
        self.assertEqual(self.total("2026-11-01", "2026-12-01 00:00"), 25 * H)
        self.assertEqual(sum(x[2] for x in core.split_hours(ts("2026-11-01 00:00"), ts("2026-11-02 00:00"))), 25 * H)

    def test_catch_up_after_days_off(self):
        core.finalize(self.c, ts("2026-12-10 12:00"))
        self.add("2026-12-10 13:00", "2026-12-10 14:00")
        self.add("2026-12-12 13:00", "2026-12-12 15:00")
        core.finalize(self.c, ts("2026-12-15 08:00"))
        s = core.state(self.c, ts("2026-12-15 08:00"))
        self.assertEqual([x["day"] for x in s["notify"]], ["2026-12-10", "2026-12-12"])
        self.assertEqual(s["recap"]["day"], "2026-12-12")
        self.assertFalse(core.finalize(self.c, ts("2026-12-15 08:01")))


class Editing(Base):
    def test_overlap(self):
        self.add("2026-12-16 09:00", "2026-12-16 10:00")
        for a, b in (("09:30", "10:30"), ("08:00", "11:00"), ("09:10", "09:20"), ("09:00", "10:00")):
            with self.assertRaises(core.ClockError):
                self.add("2026-12-16 " + a, "2026-12-16 " + b)
        self.add("2026-12-16 10:00", "2026-12-16 11:00")

    def test_overlap_with_running(self):
        core.start(self.c, 1, "", ts("2026-12-16 09:00"))
        with self.assertRaises(core.ClockError):
            self.add("2026-12-16 09:30", "2026-12-16 09:45", now="2026-12-16 10:00")
        self.add("2026-12-16 08:00", "2026-12-16 09:00", now="2026-12-16 10:00")

    def test_snap_to_neighbour(self):
        t = ts("2026-12-16 09:00")
        core.add(self.c, 1, "", t, t + 630, t + H)
        core.add(self.c, 1, "", t + 600, t + 1200, t + H)
        self.assertEqual(core.rows(self.c)[1]["start"], t + 630)

    def test_future_and_backwards(self):
        with self.assertRaises(core.ClockError):
            self.add("2026-12-16 09:00", "2026-12-16 11:00", now="2026-12-16 10:00")
        with self.assertRaises(core.ClockError):
            self.add("2026-12-16 09:00", "2026-12-16 08:00")

    def test_edit_updates_recap_and_queues_both_days(self):
        core.finalize(self.c, ts("2026-12-14 12:00"))
        self.add("2026-12-14 13:00", "2026-12-14 14:00", now="2026-12-14 15:00")
        self.assertEqual(self.queue(), [])  # the day is not over yet
        now = ts("2026-12-16 08:00")
        core.finalize(self.c, now)
        self.c.execute("DELETE FROM note_queue")
        sid = core.rows(self.c)[0]["id"]
        core.update(self.c, sid, {"end": ts("2026-12-14 16:00")}, now)
        self.assertEqual(core.state(self.c, now)["recap"]["total"], 3 * H)
        core.update(self.c, sid, {"start": ts("2026-12-15 10:00"), "end": ts("2026-12-15 11:00")}, now)
        self.assertEqual(self.queue(), ["2026-12-14", "2026-12-15"])

    def test_delete_restore(self):
        self.add("2026-12-16 09:00", "2026-12-16 10:00")
        sid, now = core.rows(self.c)[0]["id"], ts("2026-12-16 12:00")
        core.delete(self.c, sid, now)
        self.assertEqual(self.total("2026-12-16", "2026-12-16 12:00"), 0)
        core.restore(self.c, sid, now)
        self.assertEqual(self.total("2026-12-16", "2026-12-16 12:00"), H)

    def test_restore_blocked_by_new_session(self):
        self.add("2026-12-16 09:00", "2026-12-16 10:00")
        sid = core.rows(self.c)[0]["id"]
        core.delete(self.c, sid, ts("2026-12-16 12:00"))
        self.add("2026-12-16 09:30", "2026-12-16 10:30")
        with self.assertRaises(core.ClockError):
            core.restore(self.c, sid, ts("2026-12-16 12:00"))

    def test_categories(self):
        core.save_category(self.c, {"name": "Reading"})
        self.assertEqual(core.categories(self.c)[-1]["color"], len(db.DEFAULT_CATEGORIES) + 1)
        with self.assertRaises(core.ClockError):
            core.save_category(self.c, {"name": "reading"})
        core.save_category(self.c, {"id": 1, "archived": True})
        self.assertNotEqual(core.state(self.c, 1000)["last_category"], 1)


class Insights(Base):
    def seed(self, days):
        # From Mon 2026-11-02: weekdays 8:00 for 2h; Tuesdays also 14:00 for 3h.
        start = date(2026, 11, 2)
        for d in core.days_between(start, date.fromordinal(start.toordinal() + days - 1)):
            if d.weekday() < 5:
                self.add("%s 08:00" % d, "%s 10:00" % d)
            if d.weekday() == 1:
                self.add("%s 14:00" % d, "%s 17:00" % d)
        return core.day_start(date.fromordinal(start.toordinal() + days)) + 8 * H

    def test_numbers(self):
        r = core.insights(self.c, self.seed(28))
        self.assertEqual(r["days"], 28)
        self.assertEqual([x["average"] / H for x in r["weekday"]], [2, 5, 2, 2, 2, 0, 0])
        self.assertEqual(r["strongest_day"]["weekday"], 1)
        self.assertEqual(r["best_window"], {"weekday": 1, "hour": 14, "median": 3 * H, "count": 4})
        self.assertEqual(r["best_start"], {"hour": 14, "median": 3 * H, "count": 4})
        self.assertEqual((r["heatmap"][1][8], r["heatmap"][1][10], r["heatmap"][1][16]), (H, 0, H))
        self.assertEqual(r["trend"], [{"days": 7, "now": 13 * H, "before": 13 * H}])

    def test_minimum_data(self):
        r = core.insights(self.c, self.seed(13))
        self.assertEqual((r["best_window"], r["best_start"], r["strongest_day"]), (None, None, None))
        self.assertEqual(r["trend"], [])

    def test_switch_does_not_break_a_stretch(self):
        t = 1000000
        for a, b, k in ((0, H, 1), (H, 3 * H, 2), (5 * H, 6 * H, 1)):
            core.add(self.c, k, "", t + a, t + b, t + 9 * H)
        self.assertEqual(core.stretches(core.rows(self.c)), [(t, t + 3 * H), (t + 5 * H, t + 6 * H)])

    def test_forgotten_timer_does_not_move_median(self):
        now = self.seed(28)
        self.add("2026-11-07 14:00", "2026-11-08 14:00")
        self.assertEqual(core.insights(self.c, now)["best_start"]["median"], 3 * H)

    def test_empty(self):
        self.assertTrue(core.insights(self.c, 1000)["empty"])


class Notes(Base):
    def setUp(self):
        super().setUp()
        self.v = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.v)
        os.makedirs(self.v + "/_Daily")
        self.path = self.v + "/_Daily/2026-12-16.md"
        self.add("2026-12-16 09:00", "2026-12-16 10:30")

    def write(self):
        names = {k["id"]: k["name"] for k in core.categories(self.c)}
        daily_note.write(self.v, core.day_summary(self.c, date(2026, 12, 16), ts("2026-12-17 08:00")), names)
        return open(self.path, "rb").read()

    def test_existing_text_untouched(self):
        before = "# Mine\r\n\r\n- keep — this  \n\ttabs 🌙".encode()
        open(self.path, "wb").write(before)
        first = self.write()
        self.assertTrue(first.startswith(before))
        self.assertEqual(self.write(), first)
        open(self.path, "ab").write(b"\nafter\r\n")
        self.add("2026-12-16 11:00", "2026-12-16 12:00", cat=2)
        got = self.write()
        self.assertTrue(got.startswith(before) and got.endswith(b"-->\n\nafter\r\n"))
        self.assertEqual(got.count(b"work-clock:start"), 1)
        self.assertIn(b"**Total: 2h 30m** across 2 sessions", got)

    def test_template(self):
        os.makedirs(self.v + "/_templates")
        open(self.v + "/_templates/daily-note.md", "w").write("date: {{date}}\n# {{date:dddd, MMMM Do YYYY}}\n")
        self.assertTrue(self.write().startswith(b"date: 2026-12-16\n# Wednesday, December 16th 2026\n\n<!--"))

    def test_damaged_markers_left_alone(self):
        open(self.path, "w").write("x\n" + daily_note.BEGIN + "\nmine")
        with self.assertRaises(ValueError):
            self.write()
        self.assertEqual(open(self.path).read(), "x\n" + daily_note.BEGIN + "\nmine")

    def test_note_text_cannot_break_markers(self):
        core.update(self.c, 1, {"note": "a | b " + daily_note.END}, ts("2026-12-16 12:00"))
        self.assertEqual(self.write().count(b"work-clock:end -->"), 1)


if __name__ == "__main__":
    unittest.main()
