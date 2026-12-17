# Work Clock

A macOS menu bar time tracker with a local web dashboard. Clock in, clock out, and see when you work best. Everything stays on your Mac: no account, no cloud.

**Stack:** Swift menu bar app, Python standard library server, SQLite, and a React + TypeScript + Tailwind (shadcn/ui, Recharts) dashboard.

## Install

Needs macOS 14 or later, the Xcode command line tools, and Node.js.

    ./build.sh

This runs the tests, builds the dashboard and the app, and installs it to `~/Applications`. Daily notes go to an Obsidian vault folder; set the default path for `--vault` in `server/server.py` to yours.

## How it works

- **Menu bar:** click the timer to start, switch, or stop.
- **Dashboard:** http://localhost:3004 (or open Work Clock from Applications). Today, History, Insights, Categories.
- **Midnight:** the day's total goes to a Mac notification, the dashboard, and `_Daily/YYYY-MM-DD.md`. If the Mac is asleep, it happens on wake.

## Good to know

- The timer is just a saved start time, so quitting the app, sleeping or restarting never loses it. It also never stops by itself: if you forget, fix the end time with Edit.
- Work past midnight is split between the two days.
- Insights name a best time after 14 days, and only for windows with at least 4 stretches of work.
- In daily notes, only text between the `work-clock` markers is replaced.

## Where things are

| What | Where |
|---|---|
| Your logged time | `~/Library/Application Support/Work Clock/clock.db` |
| Daily backups (last 30) | `~/Library/Application Support/Work Clock/backups/` |
| Installed app | `~/Applications/Work Clock.app` |
| Log | `~/Library/Logs/Work Clock.log` |

## Changing it

Edit the source here, then run `./build.sh` (tests, builds, reinstalls; logged time is untouched). macOS may ask for Desktop access again after a rebuild.

`server/core.py` holds every rule, `server/daily_note.py` the Obsidian block, `web/src` the dashboard, `mac/WorkClock.swift` the menu bar app.

To try things without touching real data:

    /usr/bin/python3 server/server.py --port 3014 --db /tmp/test.db --vault /tmp/vault --clock-offset 3600
