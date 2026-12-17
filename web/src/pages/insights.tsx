import { useEffect, useState, type ReactNode } from "react"
import { ChartNoAxesColumn, Table2 } from "lucide-react"
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts"
import { Dot } from "@/components/sessions"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useApp } from "@/lib/app-context"
import { block, color, dayName, dur, get, hour, WEEKDAYS, type Insights } from "@/lib/clock"
import { cn } from "@/lib/utils"

function Panel({ title, sub, table, className, children }: {
  title: string; sub: string; className?: string; table: { head: string[]; rows: ReactNode[][] }; children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <Card className={cn("[--card-spacing:--spacing(6)]", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{sub}</CardDescription>
        <CardAction>
          <Button variant="ghost" size="icon-sm" aria-pressed={asTable} title={asTable ? "Show chart" : "Show table"}
            aria-label={`${asTable ? "Show chart" : "Show table"} for ${title}`} onClick={() => setAsTable(!asTable)}>
            {asTable ? <ChartNoAxesColumn /> : <Table2 />}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {asTable ? (
          <div className="max-h-80 overflow-auto">
            <Table>
              <TableHeader><TableRow>{table.head.map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
              <TableBody className="tabular-nums">{table.rows.map((r, i) => <TableRow key={i}>{r.map((x, j) => <TableCell key={j}>{x}</TableCell>)}</TableRow>)}</TableBody>
            </Table>
          </div>
        ) : children}
      </CardContent>
    </Card>
  )
}

/** Whole, evenly spaced hours for the value axis. */
function ticks(maxSecs: number) {
  const h = Math.max(maxSecs / 3600, 1)
  const step = [0.5, 1, 2, 3, 4, 5, 10, 20, 40].find((s) => h / s <= 4) ?? 50
  return Array.from({ length: Math.ceil(h / step) + 1 }, (_, i) => i * step * 3600)
}

type Datum = { label: string; title: string; sub?: string; [key: string]: number | string | undefined }
type Series = { key: string; name: string; color: string }

/** Rounds only the top of the stack and leaves a gap above lower segments. */
function segment(series: Series[], i: number) {
  return (props: unknown) => {
    const { x, y, width, height, fill, payload } = props as { x: number; y: number; width: number; height: number; fill: string; payload: Datum }
    if (!height || height < 0.5) return <g />
    const top = !series.slice(i + 1).some((s) => payload[s.key])
    const y0 = top ? y : y + Math.min(2, height / 2), h = y + height - y0, r = top ? Math.min(4, h, width / 2) : 0
    return <path fill={fill} d={`M${x},${y0 + h}V${y0 + r}Q${x},${y0} ${x + r},${y0}H${x + width - r}Q${x + width},${y0} ${x + width},${y0 + r}V${y0 + h}Z`} />
  }
}

function Columns({ data, series, interval = 0, labelled }: { data: Datum[]; series: Series[]; interval?: number; labelled?: boolean }) {
  const config = Object.fromEntries(series.map((s) => [s.key, { label: s.name, color: s.color }])) satisfies ChartConfig
  const t = ticks(Math.max(...data.map((d) => series.reduce((a, s) => a + ((d[s.key] as number) || 0), 0))))
  return (
    <ChartContainer config={config} className="aspect-auto h-60 w-full">
      <BarChart data={data} margin={{ top: labelled ? 18 : 6, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tick={{ fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} tickMargin={10} interval={interval} />
        <YAxis width={34} tick={{ fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} ticks={t} domain={[0, t.at(-1)!]} tickFormatter={(v: number) => `${v / 3600}h`} />
        <ChartTooltip isAnimationActive={false} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as Datum | undefined
          if (!active || !d) return null
          const shown = series.filter((s) => d[s.key])
          return (
            <div className="grid min-w-32 gap-1.5 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
              <div className="font-medium">{d.title}</div>
              {series.length === 1 && <div className="tabular-nums">{dur((d[series[0].key] as number) || 0)}</div>}
              {series.length > 1 && shown.map((s) => (
                <div key={s.key} className="flex items-center gap-2">
                  <span className="size-2 rounded-full" style={{ background: s.color }} />
                  <span className="text-muted-foreground">{s.name}</span>
                  <span className="ml-auto pl-4 tabular-nums">{dur(d[s.key] as number)}</span>
                </div>
              ))}
              {d.sub && <div className="text-muted-foreground">{d.sub}</div>}
            </div>
          )
        }} />
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} maxBarSize={24} isAnimationActive={false} shape={segment(series, i)}>
            {labelled && <LabelList dataKey={s.key} position="top" className="fill-foreground" fontSize={12} formatter={(v: unknown) => (v ? dur(v as number).replace(" ", "\u00a0") : "")} />}
          </Bar>
        ))}
      </BarChart>
    </ChartContainer>
  )
}

function Heatmap({ data }: { data: number[][] }) {
  const max = Math.max(...data.flat(), 1)
  const shade = (v: number) => (v < 1 ? "var(--muted)" : `color-mix(in oklab, var(--c1) ${18 + 82 * (v / max)}%, var(--card))`)
  return (
    <div className="overflow-x-auto">
      <div className="min-w-140 pb-1">
        {data.map((row, w) => (
          <div key={w} className="mb-1 flex items-center gap-1">
            <span className="w-9 text-xs text-muted-foreground">{WEEKDAYS[w].slice(0, 3)}</span>
            {row.map((v, h) => (
              <Tooltip key={h}>
                <TooltipTrigger asChild>
                  <div tabIndex={v >= 1 ? 0 : -1} role="img" aria-label={`${WEEKDAYS[w]} ${hour(h)}, ${dur(v)} on average`}
                    className="h-7 flex-1 rounded-sm" style={{ background: shade(v) }} />
                </TooltipTrigger>
                <TooltipContent>{WEEKDAYS[w]}, {hour(h)} to {hour(h + 1)}: {dur(v)} on average</TooltipContent>
              </Tooltip>
            ))}
          </div>
        ))}
        <div className="mt-2 flex gap-1 pl-10 text-xs text-muted-foreground">
          {Array.from({ length: 24 }, (_, h) => <span key={h} className="w-0 flex-1 whitespace-nowrap">{h % 3 === 0 && hour(h)}</span>)}
        </div>
        <div className="mt-4 flex items-center gap-2 pl-10 text-xs text-muted-foreground">
          0m
          <span className="h-2 w-28 rounded-full" style={{ background: `linear-gradient(to right, ${shade(1)}, ${shade(max)})` }} />
          {dur(max)} per hour
        </div>
      </div>
    </div>
  )
}

function Findings({ d }: { d: Insights }) {
  const facts: { label: string; value: string; detail: string }[] = []
  if (d.best_window) {
    const b = d.best_window
    facts.push({ label: "Best window", value: `${WEEKDAYS[b.weekday]}, ${block(b.hour)}`, detail: `Work you start then typically lasts ${dur(b.median)}, over ${b.count} stretches` })
  }
  if (d.best_start) {
    const b = d.best_start
    facts.push({ label: "Best start time, any day", value: block(b.hour), detail: `Typically ${dur(b.median)} before a break, over ${b.count} stretches` })
  }
  if (d.strongest_day) {
    const s = d.strongest_day
    facts.push({ label: "Biggest day", value: WEEKDAYS[s.weekday], detail: `${dur(s.average)} on average, over ${s.days} ${WEEKDAYS[s.weekday]}s` })
  }
  for (const t of d.trend) {
    const diff = t.now - t.before
    facts.push({ label: `Last ${t.days} days`, value: dur(t.now), detail: `${Math.abs(diff) < 60 ? "Same as" : `${dur(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than`} the ${t.days} days before` })
  }
  const left = d.min_days - d.days
  const named = d.best_window || d.best_start
  return (
    <Card className="[--card-spacing:--spacing(6)]">
      <CardHeader>
        <CardTitle>{named ? "When you work longest" : "Still learning your pattern"}</CardTitle>
        <CardDescription>
          {left > 0
            ? `${left} more day${left === 1 ? "" : "s"} of tracking until this names your best times. The charts below fill in as you go.`
            : named ? "Based on how long you work, not how good the work was. Switching category without a break counts as one stretch."
              : `A start time needs at least ${d.min_stretches} stretches of work, and another to compare with, before it can be called your best.`}
        </CardDescription>
      </CardHeader>
      {facts.length > 0 && (
        <CardContent>
          <dl className="divide-y">
            {facts.map((f) => (
              <div key={f.label} className="grid gap-x-6 gap-y-0.5 py-3 first:pt-0 last:pb-0 sm:grid-cols-[12rem_14rem_1fr] sm:items-baseline">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="text-base font-medium">{f.value}</dd>
                <dd className="text-muted-foreground">{f.detail}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      )}
    </Card>
  )
}

const RANGES = [["30", "Last 30 days"], ["90", "Last 90 days"], ["all", "All time"]]

export function InsightsPage() {
  const { state, version } = useApp()
  const [range, setRange] = useState("90")
  const [data, setData] = useState<Insights | { empty: true } | null>(null)
  useEffect(() => {
    let stale = false
    get<Insights>(`/api/insights${range === "all" ? "" : `?days=${range}`}`).then((d) => { if (!stale) setData(d) }).catch(() => {})
    return () => { stale = true }
  }, [range, version, state.today.day])

  if (!data) return null
  if (data.empty)
    return (
      <Card>
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle>Nothing to analyze yet</EmptyTitle>
            <EmptyDescription>Log your first session and your patterns will start to show here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Card>
    )
  const d = data
  const short = (day: string) => dayName(day, { month: "short", day: "numeric" })
  const starts = d.by_start.filter((b) => b.count)
  const longest = Math.max(...starts.map((b) => b.median), 1)
  const used = state.categories.filter((c) => d.weekly.some((w) => w.by_category[c.id]))
  const total = (w: Insights["weekly"][number]) => Object.values(w.by_category).reduce((a, b) => a + b, 0)
  const one = [{ key: "value", name: "Worked", color: "var(--c1)" }]

  return (
    <>
      <div className="flex items-center gap-3">
        <Select value={range} onValueChange={setRange}>
          <SelectTrigger className="w-36" aria-label="Date range"><SelectValue /></SelectTrigger>
          <SelectContent position="popper">{RANGES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">{d.days} finished day{d.days === 1 ? "" : "s"} of data</span>
      </div>

      <Findings d={d} />

      {d.days > 0 && (
        <>
          <Panel title="When you work" sub="Average time worked in each hour of the week"
            table={{ head: ["Day", "Hour", "Average"], rows: d.heatmap.flatMap((r, w) => r.flatMap((v, h) => (v >= 1 ? [[WEEKDAYS[w], hour(h), dur(v)]] : []))) }}>
            <Heatmap data={d.heatmap} />
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
            <Panel title="How long you last, by start time" sub="Typical (median) unbroken stretch of work"
              table={{ head: ["Started", "Typical length", "Stretches"], rows: starts.map((b) => [block(b.hour), dur(b.median), b.count]) }}>
              {starts.length ? (
                <div className="grid gap-3">
                  {starts.map((b) => (
                    <Tooltip key={b.hour}>
                      <TooltipTrigger asChild>
                        <div tabIndex={0} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-3">
                          <span className="text-muted-foreground">{block(b.hour)}</span>
                          <div className="h-4 rounded-r-sm" style={{ width: `${(b.median / longest) * 100}%`, background: "var(--c1)" }} />
                          <span className="text-right tabular-nums">{dur(b.median)}</span>
                        </div>
                      </TooltipTrigger>
                      <TooltipContent>{b.count} stretch{b.count === 1 ? "" : "es"}</TooltipContent>
                    </Tooltip>
                  ))}
                </div>
              ) : <p className="text-muted-foreground">No finished stretches in this range yet.</p>}
            </Panel>
            <Panel title="Your week" sub="Average per weekday, counting days off as zero"
              table={{ head: ["Day", "Average", "Days counted"], rows: d.weekday.map((w) => [WEEKDAYS[w.weekday], dur(w.average), w.days]) }}>
              <Columns labelled series={one} data={d.weekday.map((w) => ({
                label: WEEKDAYS[w.weekday].slice(0, 3), title: WEEKDAYS[w.weekday], value: w.average, sub: `Average over ${w.days} day${w.days === 1 ? "" : "s"}`,
              }))} />
            </Panel>
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
        <Panel title="Daily total" sub="Last 30 days, including today so far"
          table={{ head: ["Day", "Worked"], rows: [...d.daily].reverse().map((x) => [dayName(x.day), dur(x.seconds)]) }}>
          <Columns series={one} interval={Math.ceil(d.daily.length / 6) - 1}
            data={d.daily.map((x) => ({ label: short(x.day), title: dayName(x.day), value: x.seconds }))} />
        </Panel>
        <Panel title="Where the hours go" sub="By category, last 8 weeks, starting Mondays"
          table={{ head: ["Week of", ...used.map((c) => c.name), "Total"], rows: [...d.weekly].reverse().map((w) => [short(w.week), ...used.map((c) => dur(w.by_category[c.id] ?? 0)), dur(total(w))]) }}>
          <Columns series={used.map((c) => ({ key: `c${c.id}`, name: c.name, color: color(c) }))}
            data={d.weekly.map((w) => ({
              label: short(w.week), title: w.current ? "This week so far" : `Week of ${short(w.week)}`, sub: `${dur(total(w))} in total`,
              ...Object.fromEntries(used.map((c) => [`c${c.id}`, w.by_category[c.id] ?? 0])),
            }))} />
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
            {used.map((c) => <span key={c.id} className="flex items-center gap-1.5"><Dot c={c} />{c.name}</span>)}
          </div>
        </Panel>
      </div>
    </>
  )
}
