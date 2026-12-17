"""Writes the work log into Obsidian daily notes. Only text between the two markers is ever replaced."""
import os, re
from datetime import datetime

BEGIN, END = "<!-- work-clock:start -->", "<!-- work-clock:end -->"


def duration(secs):
    m = int(secs) // 60
    return "%dh %02dm" % (m // 60, m % 60) if m >= 60 else "%dm" % m


def _text(s):
    return s.replace("<!--", "").replace("-->", "").replace("|", "/")


def block(summary, names):
    at = lambda ts: datetime.fromtimestamp(ts).strftime("%-I:%M %p")
    n = len(summary["sessions"])
    out = [BEGIN, "## ⏱ Work log", "", "**Total: %s** across %d session%s" % (
        duration(summary["total"]), n, "" if n == 1 else "s"), ""]
    out += ["- %s: %s" % (_text(names[x["category_id"]]), duration(x["seconds"])) for x in summary["by_category"]]
    if n:
        out += ["", "| Time | Length | Category | Note |", "|---|---|---|---|"]
        out += ["| %s to %s | %s | %s | %s |" % (at(s["from"]), at(s["to"]), duration(s["seconds"]),
                                                 _text(names[s["category_id"]]), _text(s["note"]))
                for s in summary["sessions"]]
    return "\n".join(out + [END])


def _moment(fmt, t):
    suffix = "th" if 10 <= t.day % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(t.day % 10, "th")
    tokens = {"dddd": t.strftime("%A"), "ddd": t.strftime("%a"), "MMMM": t.strftime("%B"), "MMM": t.strftime("%b"),
              "MM": t.strftime("%m"), "M": str(t.month), "YYYY": t.strftime("%Y"), "YY": t.strftime("%y"),
              "Do": "%d%s" % (t.day, suffix), "DD": t.strftime("%d"), "D": str(t.day)}
    return re.sub("|".join(sorted(tokens, key=len, reverse=True)), lambda m: tokens[m.group()], fmt)


def _read(path):
    with open(path, encoding="utf-8", newline="") as f:
        return f.read()


def _from_template(vault, day):
    path = os.path.join(vault, "_templates", "daily-note.md")
    if not os.path.exists(path):
        return ""
    t = datetime.strptime(day, "%Y-%m-%d")
    s = _read(path)
    s = re.sub(r"\{\{date:([^}]+)\}\}", lambda m: _moment(m.group(1), t), s)
    return s.replace("{{date}}", day).replace("{{title}}", day)


def write(vault, summary, names):
    if not os.path.isdir(vault):
        raise OSError("Vault folder not found: %s" % vault)
    path = os.path.join(vault, "_Daily", summary["day"] + ".md")
    exists = os.path.exists(path)
    if not exists and not summary["total"]:
        return
    text = _read(path) if exists else _from_template(vault, summary["day"])
    new = block(summary, names)
    i, j = text.find(BEGIN), text.find(END)
    if i >= 0 and j > i:
        text = text[:i] + new + text[j + len(END):]
    elif i >= 0 or j >= 0:
        raise ValueError("The work log markers in %s.md are damaged, so it was left alone." % summary["day"])
    elif summary["total"]:
        text += ("" if not text or text.endswith("\n\n") else "\n" if text.endswith("\n") else "\n\n") + new + "\n"
    else:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".work-clock.tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    os.replace(tmp, path)
