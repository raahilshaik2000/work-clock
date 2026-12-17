import { useEffect, useState } from "react"
import { Play, Square, X } from "lucide-react"
import { Dot, SessionTable, Timeline, TimelineAxis } from "@/components/sessions"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useApp } from "@/lib/app-context"
import { clock, color, dayName, dur, time, type Day } from "@/lib/clock"
import { cn } from "@/lib/utils"

/** Between refreshes, keep the running session and the day's totals moving. */
function useLiveDay(): Day {
  const { state, now } = useApp()
  const extra = state.running ? Math.max(0, now - state.now) : 0
  const t = state.today
  const by = t.by_category.map((b) => (b.category_id === state.running?.category_id ? { ...b, seconds: b.seconds + extra } : b))
  return {
    ...t, total: t.total + extra, by_category: by.sort((a, b) => b.seconds - a.seconds),
    sessions: t.sessions.map((s) => (s.end === null ? { ...s, seconds: s.seconds + extra, to: s.to + extra } : s)),
  }
}

function Recap({ recap }: { recap: Day }) {
  const { state, act } = useApp()
  return (
    <Card>
      <CardHeader>
        <CardDescription>{dayName(recap.day)}</CardDescription>
        <CardTitle>You worked {dur(recap.total)} across {recap.sessions.length} session{recap.sessions.length === 1 ? "" : "s"}</CardTitle>
        <CardAction>
          <Button variant="ghost" size="icon-sm" aria-label="Dismiss recap" onClick={() => act("/api/recap/dismiss", { day: recap.day })}><X /></Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">
        <span>Longest session {dur(recap.longest)}</span>
        {recap.by_category.map((b) => {
          const c = state.categories.find((k) => k.id === b.category_id)
          return <span key={b.category_id} className="flex items-center gap-2"><Dot c={c} />{c?.name} {dur(b.seconds)}</span>
        })}
      </CardContent>
    </Card>
  )
}

function TimerCard({ total }: { total: number }) {
  const { state, now, act } = useApp()
  const { running } = state
  const cats = state.categories.filter((c) => !c.archived || c.id === running?.category_id)
  const [picked, setPicked] = useState(state.last_category)
  const [note, setNote] = useState(running?.note ?? "")
  const [busy, setBusy] = useState(false)
  const selected = running?.category_id ?? (cats.some((c) => c.id === picked) ? picked : state.last_category)
  const current = state.categories.find((c) => c.id === selected)

  // Follow the running session, including one started or stopped from the menu bar.
  useEffect(() => { setNote(running?.note ?? "") }, [running?.id, running?.note])

  async function run(path: string, body?: object) {
    setBusy(true)
    await act(path, body)
    setBusy(false)
  }
  const choose = (id: number) => {
    setPicked(id)
    if (running && id !== running.category_id) run("/api/switch", { category_id: id })
  }
  const saveNote = async () => {
    if (running && note.trim() !== running.note) await act("/api/session/update", { id: running.id, note })
  }
  const toggle = async () => {
    if (!running) return run("/api/start", { category_id: selected, note })
    await saveNote()
    run("/api/stop")
  }

  return (
    <Card className="[--card-spacing:--spacing(6)] lg:col-span-2">
      <CardContent className="flex flex-wrap items-center justify-between gap-6">
        <div>
          <p className="flex items-center gap-2 text-muted-foreground">
            {running ? <><Dot c={current} className="breathe" />{current?.name}, started {time(running.start)}</> : total ? "Ready for the next session" : "Ready when you are"}
          </p>
          <p role="timer" className={cn("mt-2 text-6xl leading-none font-medium tracking-tighter tabular-nums sm:text-7xl", !running && "text-muted-foreground/50")}>
            {clock(running ? now - running.start : 0)}
          </p>
        </div>
        <Button size="lg" variant={running ? "outline" : "default"} disabled={busy} onClick={toggle} className="h-12 w-full text-base sm:w-36">
          {running ? <Square className="fill-current" /> : <Play className="fill-current" />}{running ? "Stop" : "Start"}
        </Button>
      </CardContent>
      <CardContent className="mt-auto grid gap-5">
        <div className="grid gap-2">
          <Label id="cats">{running ? "Switch category" : "Category"}</Label>
          <div role="group" aria-labelledby="cats" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {cats.map((c) => (
              <Button key={c.id} variant="outline" disabled={busy} aria-pressed={c.id === selected} onClick={() => choose(c.id)}
                className={cn("h-9 min-w-0 justify-start gap-2.5 px-3 font-normal", c.id === selected
                  ? "border-foreground/60 bg-muted font-medium dark:border-foreground/60 dark:bg-input/60" : "text-muted-foreground")}>
                <Dot c={c} /><span className="truncate">{c.name}</span>
              </Button>
            ))}
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="timer-note">Note</Label>
          <Input id="timer-note" className="h-9" placeholder="What are you working on? (optional)" maxLength={300} value={note}
            onChange={(e) => setNote(e.target.value)} onBlur={saveNote}
            onKeyDown={(e) => { if (e.key === "Enter") { if (running) e.currentTarget.blur(); else toggle() } }} />
        </div>
      </CardContent>
    </Card>
  )
}

function TotalCard({ day }: { day: Day }) {
  const { state } = useApp()
  return (
    <Card className="[--card-spacing:--spacing(6)]">
      <CardHeader className="gap-2">
        <CardDescription>Worked today</CardDescription>
        <CardTitle className="text-4xl leading-none font-medium tracking-tight tabular-nums">{dur(day.total)}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {day.by_category.length ? day.by_category.map((b) => {
          const c = state.categories.find((k) => k.id === b.category_id)
          return (
            <div key={b.category_id} className="grid gap-1.5">
              <div className="flex justify-between gap-3"><span className="truncate">{c?.name}</span><span className="text-muted-foreground tabular-nums">{dur(b.seconds)}</span></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${(b.seconds / Math.max(day.total, 1)) * 100}%`, background: color(c) }} />
              </div>
            </div>
          )
        }) : <p className="text-muted-foreground">Time by category shows up here once you start.</p>}
      </CardContent>
    </Card>
  )
}

export function Today() {
  const { state, now } = useApp()
  const day = useLiveDay()
  return (
    <>
      {state.recap && <Recap recap={state.recap} />}
      <div className="grid gap-4 lg:grid-cols-3 lg:gap-6">
        <TimerCard total={day.total} />
        <TotalCard day={day} />
      </div>
      <Card className="[--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle>Sessions</CardTitle>
        </CardHeader>
        <CardContent>
          <Timeline day={day} now={now} />
          <TimelineAxis className="mt-2.5" />
        </CardContent>
        <CardContent>
          {day.sessions.length ? <SessionTable day={day} /> : (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyTitle>No sessions yet today</EmptyTitle>
                <EmptyDescription>Pick a category and press Start. Each session is listed here when you stop.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </>
  )
}
