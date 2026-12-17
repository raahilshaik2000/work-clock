import { Ellipsis, Pencil, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useApp } from "@/lib/app-context"
import { color, dur, hour, time, type Category, type Day, type DaySession } from "@/lib/clock"
import { cn } from "@/lib/utils"

export const Dot = ({ c, className }: { c?: Category; className?: string }) => (
  <span className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: color(c) }} />
)

export const TimelineAxis = ({ className }: { className?: string }) => (
  <div className={cn("flex justify-between text-xs text-muted-foreground tabular-nums", className)}>
    {[0, 6, 12, 18, 24].map((h) => <span key={h}>{hour(h)}</span>)}
  </div>
)

/** One day as a 24-hour strip. */
export function Timeline({ day, now, className }: { day: Day; now?: number; className?: string }) {
  const { state } = useApp()
  const at = (ts: number) => `${((ts - day.from) / (day.to - day.from)) * 100}%`
  return (
    <div className={cn("relative h-10 rounded-md bg-muted", className)}>
      {[25, 50, 75].map((x) => <span key={x} className="absolute inset-y-0 w-px bg-foreground/8" style={{ left: `${x}%` }} />)}
      {day.sessions.map((s) => {
        const c = state.categories.find((k) => k.id === s.category_id)
        return (
          <Tooltip key={s.id}>
            <TooltipTrigger asChild>
              <span tabIndex={0} role="img" aria-label={`${c?.name}, ${time(s.from)} to ${s.end ? time(s.to) : "now"}, ${dur(s.seconds)}`}
                className="absolute inset-y-1 min-w-1 rounded-sm ring-1 ring-muted" style={{ left: at(s.from), width: `calc(${at(s.to)} - ${at(s.from)})`, background: color(c) }} />
            </TooltipTrigger>
            <TooltipContent>{c?.name}, {time(s.from)} to {s.end ? time(s.to) : "now"} ({dur(s.seconds)})</TooltipContent>
          </Tooltip>
        )
      })}
      {now && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: at(now) }} />}
    </div>
  )
}

const range = (s: DaySession, day: Day) =>
  `${s.start < day.from ? "Day before" : time(s.from)} to ${!s.end ? "now" : s.end > day.to ? "next day" : time(s.to)}`

export function SessionTable({ day }: { day: Day }) {
  const { state, edit, remove } = useApp()
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Category</TableHead>
          <TableHead>Time</TableHead>
          <TableHead className="hidden w-2/5 md:table-cell">Note</TableHead>
          <TableHead className="text-right">Length</TableHead>
          <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...day.sessions].reverse().map((s) => {
          const c = state.categories.find((k) => k.id === s.category_id)
          return (
            <TableRow key={s.id}>
              <TableCell className="font-medium"><span className="flex items-center gap-2"><Dot c={c} className={s.end ? "" : "breathe"} />{c?.name}</span></TableCell>
              <TableCell className="text-muted-foreground tabular-nums">{range(s, day)}</TableCell>
              <TableCell className="hidden max-w-0 truncate text-muted-foreground md:table-cell" title={s.note}>{s.note}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">{dur(s.seconds)}</TableCell>
              <TableCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c?.name} at ${time(s.from)}`}><Ellipsis /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => edit(s)}><Pencil />Edit</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => remove(s)}><Trash2 />Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
