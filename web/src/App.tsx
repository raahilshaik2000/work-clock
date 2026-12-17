import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CalendarDays, ChartNoAxesColumn, Clock, MonitorCog, Moon, Plus, Square, Sun, Tag, Timer, TriangleAlert } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import { SessionDialog } from "@/components/session-dialog"
import { Dot } from "@/components/sessions"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar"
import { Toaster } from "@/components/ui/sonner"
import { Context, useApp, type AppContext, type Draft } from "@/lib/app-context"
import { clock, dayName, get, post, type State } from "@/lib/clock"
import { Categories } from "@/pages/categories"
import { History } from "@/pages/history"
import { InsightsPage } from "@/pages/insights"
import { Today } from "@/pages/today"

const PAGES = [
  { id: "today", title: "Today", icon: Timer, page: Today },
  { id: "history", title: "History", icon: CalendarDays, page: History },
  { id: "insights", title: "Insights", icon: ChartNoAxesColumn, page: InsightsPage },
  { id: "categories", title: "Categories", icon: Tag, page: Categories },
]
const fromHash = () => PAGES.find((p) => p.id === location.hash.slice(1)) ?? PAGES[0]

function ThemeMenu() {
  const { theme, setTheme } = useTheme()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Change theme"><Sun className="dark:hidden" /><Moon className="hidden dark:block" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light"><Sun />Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon />Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><MonitorCog />Match Mac</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function AppSidebar({ current }: { current: string }) {
  const { state, now, act } = useApp()
  const { setOpenMobile } = useSidebar()
  const r = state.running
  const c = state.categories.find((k) => k.id === r?.category_id)
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <div className="flex h-8 items-center gap-2 px-1 font-medium">
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground"><Clock className="size-3.5" /></span>
          <span className="truncate group-data-[collapsible=icon]:hidden">Work Clock</span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {PAGES.map((p) => (
                <SidebarMenuItem key={p.id}>
                  <SidebarMenuButton asChild isActive={p.id === current} tooltip={p.title} onClick={() => setOpenMobile(false)}>
                    <a href={`#${p.id}`} aria-current={p.id === current ? "page" : undefined}><p.icon /><span>{p.title}</span></a>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {r && current !== "today" && (
        <SidebarFooter className="group-data-[collapsible=icon]:hidden">
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-background p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><Dot c={c} className="breathe" /><span className="truncate">{c?.name}</span></div>
              <div className="mt-1 text-lg leading-none font-medium tabular-nums">{clock(now - r.start)}</div>
            </div>
            <Button variant="outline" size="icon-sm" aria-label="Stop timer" onClick={() => act("/api/stop")}><Square className="fill-current" /></Button>
          </div>
        </SidebarFooter>
      )}
    </Sidebar>
  )
}

export default function App() {
  const [page, setPage] = useState(fromHash)
  const [state, setState] = useState<State | null>(null)
  const [offline, setOffline] = useState(false)
  const [version, setVersion] = useState(0)
  const [now, setNow] = useState(() => Date.now() / 1000)
  const [draft, setDraft] = useState<Draft | null>(null)
  const skew = useRef(0)

  const accept = useCallback((s: State) => {
    skew.current = s.now - Math.floor(Date.now() / 1000)
    setNow(Date.now() / 1000 + skew.current)
    setState(s)
    setOffline(false)
  }, [])
  const refresh = useCallback(() => get<State>("/api/state").then(accept).catch(() => setOffline(true)), [accept])

  useEffect(() => {
    refresh()
    const poll = setInterval(refresh, 5000)
    const tick = setInterval(() => setNow(Date.now() / 1000 + skew.current), 1000)
    const onHash = () => setPage(fromHash())
    window.addEventListener("focus", refresh)
    window.addEventListener("hashchange", onHash)
    return () => {
      clearInterval(poll)
      clearInterval(tick)
      window.removeEventListener("focus", refresh)
      window.removeEventListener("hashchange", onHash)
    }
  }, [refresh])

  const act = useCallback<AppContext["act"]>(async (path, body, done, undo) => {
    try {
      accept(await post(path, body))
      setVersion((v) => v + 1)
      if (done) toast.success(done, undo && { duration: 10000, action: { label: "Undo", onClick: undo } })
      return true
    } catch (e) {
      toast.error(e instanceof TypeError ? "Work Clock isn't running. Open the app and try again." : (e as Error).message)
      return false
    }
  }, [accept])

  const remove = useCallback<AppContext["remove"]>(({ id }) =>
    act("/api/session/delete", { id }, "Session deleted", () => act("/api/session/restore", { id }, "Session restored")), [act])

  const edit = useCallback((d?: Draft) => {
    if (d || !state) return setDraft(d ?? null)
    const end = Math.floor(state.now / 60) * 60
    setDraft({ category_id: state.last_category, note: "", start: end - 3600, end })
  }, [state])

  const context = useMemo(() => state && { state, now, version, act, edit, remove }, [state, now, version, act, edit, remove])

  const running = state?.running
  const name = running && state.categories.find((c) => c.id === running.category_id)?.name
  useEffect(() => {
    document.title = running ? `${clock(now - running.start)} ${name}` : "Work Clock"
  }, [running, name, now])

  const offlineAlert = offline && (
    <Alert>
      <TriangleAlert />
      <AlertTitle>Can't reach Work Clock</AlertTitle>
      <AlertDescription>Open the Work Clock app to reconnect. A running timer keeps counting.</AlertDescription>
    </Alert>
  )
  if (!context) return <div className="mx-auto max-w-lg p-6">{offlineAlert}</div>

  return (
    <Context.Provider value={context}>
      <SidebarProvider style={{ "--sidebar-width": "14rem" } as React.CSSProperties}>
        <AppSidebar current={page.id} />
        <SidebarInset className="min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 lg:px-6">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mx-1 data-vertical:h-4 data-vertical:self-center" />
            <h1 className="font-medium">{page.title}</h1>
            {page.id === "today" && <span className="hidden text-sm text-muted-foreground sm:inline">{dayName(context.state.today.day)}</span>}
            <div className="ml-auto flex items-center gap-1">
              {(page.id === "today" || page.id === "history") && (
                <Button variant="outline" size="sm" onClick={() => edit()}><Plus />Add session</Button>
              )}
              <ThemeMenu />
            </div>
          </header>
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 lg:gap-6 lg:p-6">
            {offlineAlert}
            {context.state.note_error && (
              <Alert><TriangleAlert /><AlertTitle>Daily note not updated</AlertTitle><AlertDescription>{context.state.note_error}</AlertDescription></Alert>
            )}
            <page.page />
          </div>
        </SidebarInset>
        {draft && <SessionDialog draft={draft} close={() => setDraft(null)} />}
        <Toaster position="bottom-right" />
      </SidebarProvider>
    </Context.Provider>
  )
}
