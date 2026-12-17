import { useEffect, useState } from "react"
import { ChevronDown } from "lucide-react"
import { SessionTable, Timeline, TimelineAxis } from "@/components/sessions"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { useApp } from "@/lib/app-context"
import { dayName, dur, get, type Day } from "@/lib/clock"

type Page = { days: Day[]; more: boolean }
const COLS = "grid grid-cols-[1fr_auto_1rem] items-center gap-x-4 px-5 md:grid-cols-[8rem_1fr_5.5rem_4.5rem_1rem]"

export function History() {
  const { state, version } = useApp()
  const [days, setDays] = useState<Day[] | null>(null)
  const [more, setMore] = useState(false)
  const [pages, setPages] = useState(1)

  useEffect(() => {
    let stale = false
    ;(async () => {
      const all: Day[] = []
      let page: Page = { days: [], more: true }
      for (let i = 0; i < pages && page.more; i++) {
        const before = all.at(-1)?.day
        page = await get<Page>(`/api/history${before ? `?before=${before}` : ""}`)
        all.push(...page.days)
      }
      if (!stale) { setDays(all); setMore(page.more) }
    })().catch(() => {})
    return () => { stale = true }
  }, [version, pages, state.today.day])

  if (!days) return null
  if (!days.length)
    return (
      <Card>
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle>No history yet</EmptyTitle>
            <EmptyDescription>Every day you work is listed here with its sessions and total.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Card>
    )
  return (
    <>
      <Card className="gap-0 py-0">
        <div className={`${COLS} hidden border-b py-3 md:grid`}>
          <span />
          <TimelineAxis />
        </div>
        {days.map((d) => (
          <Collapsible key={d.day} className="group/day border-b last:border-b-0">
            <div className={`${COLS} relative py-3 hover:bg-muted/40`}>
              <span className="font-medium">{d.day === state.today.day ? "Today" : dayName(d.day, { weekday: "short", month: "short", day: "numeric" })}</span>
              <Timeline day={d} className="z-10 hidden h-7 md:block" />
              <span className="hidden text-right text-muted-foreground tabular-nums md:block">{d.sessions.length} session{d.sessions.length === 1 ? "" : "s"}</span>
              <span className="text-right font-medium tabular-nums">{dur(d.total)}</span>
              <CollapsibleTrigger aria-label={`Sessions for ${dayName(d.day)}`} className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring">
                <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]/day:rotate-180" />
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent className="px-5 pb-4">
              <Timeline day={d} className="mb-3 h-7 md:hidden" />
              <SessionTable day={d} />
            </CollapsibleContent>
          </Collapsible>
        ))}
      </Card>
      {more && <Button variant="outline" className="self-center" onClick={() => setPages(pages + 1)}>Show older days</Button>}
    </>
  )
}
