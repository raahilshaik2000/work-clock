export type Category = { id: number; name: string; color: number; archived: number }
export type DaySession = {
  id: number; category_id: number; note: string
  start: number; end: number | null; from: number; to: number; seconds: number
}
export type Share = { category_id: number; seconds: number }
export type Day = {
  day: string; from: number; to: number; total: number; longest: number
  sessions: DaySession[]; by_category: Share[]
}
export type State = {
  now: number
  running: { id: number; category_id: number; note: string; start: number } | null
  categories: Category[]
  last_category: number
  today: Day
  recap: Day | null
  note_error: string | null
}
export type Insights = {
  empty: false; first_day: string; days: number; min_days: number; min_stretches: number; stretches: number
  best_window: { weekday: number; hour: number; median: number; count: number } | null
  best_start: { hour: number; median: number; count: number } | null
  strongest_day: { weekday: number; average: number; days: number } | null
  weekday: { weekday: number; days: number; average: number }[]
  heatmap: number[][]
  by_start: { hour: number; count: number; median: number }[]
  weekly: { week: string; current: boolean; by_category: Record<string, number> }[]
  daily: { day: string; seconds: number }[]
  trend: { days: number; now: number; before: number }[]
}

export async function get<T>(path: string): Promise<T> {
  const r = await fetch(path)
  const body = await r.json()
  if (!r.ok) throw new Error(body.error)
  return body
}

export async function post(path: string, body: object = {}): Promise<State> {
  const r = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  })
  const out = await r.json()
  if (!r.ok) throw new Error(out.error)
  return out
}

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
export const color = (c?: Category) => `var(--c${c?.color ?? 1})`

const pad = (n: number) => String(n).padStart(2, "0")

/** 1h 05m, 42m, 30s */
export function dur(secs: number) {
  const s = Math.max(0, Math.round(secs))
  if (s < 60) return s ? `${s}s` : "0m"
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${pad(m % 60)}m`
}

/** 1:05:09 */
export function clock(secs: number) {
  const s = Math.max(0, Math.floor(secs))
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
}

export const time = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })

export function hour(h: number) {
  const x = h % 24
  return `${x % 12 || 12} ${x < 12 ? "AM" : "PM"}`
}
export const block = (h: number) => `${hour(h)} to ${hour(h + 2)}`

export function dayName(day: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }) {
  return new Date(day + "T12:00").toLocaleDateString("en-US", opts)
}

/** Epoch seconds to and from the value of a datetime-local input. */
export function toInput(ts: number) {
  const d = new Date(ts * 1000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export const fromInput = (v: string) => Math.floor(new Date(v).getTime() / 1000)
