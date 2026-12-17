import { useState } from "react"
import { Archive, ArchiveRestore, Plus } from "lucide-react"
import { Dot } from "@/components/sessions"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useApp } from "@/lib/app-context"
import type { Category } from "@/lib/clock"

const COLORS = ["Blue", "Orange", "Aqua", "Yellow", "Magenta", "Green", "Violet", "Red"]

function Row({ c }: { c: Category }) {
  const { act } = useApp()
  const [name, setName] = useState(c.name)
  const rename = async () => {
    if (name.trim() === c.name) return setName(c.name)
    if (!(await act("/api/category", { id: c.id, name }, "Category renamed"))) setName(c.name)
  }
  return (
    <div className="flex items-center gap-2">
      <Input className="min-w-0 flex-1" aria-label={`Name of ${c.name}`} maxLength={40} value={name}
        onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      <Select value={String(c.color)} onValueChange={(v) => act("/api/category", { id: c.id, color: +v })}>
        <SelectTrigger className="w-32" aria-label={`Color of ${c.name}`}><SelectValue /></SelectTrigger>
        <SelectContent position="popper">
          {COLORS.map((x, i) => <SelectItem key={x} value={String(i + 1)}><Dot c={{ ...c, color: i + 1 }} />{x}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button variant="ghost" size="icon" aria-label={`${c.archived ? "Restore" : "Archive"} ${c.name}`} title={c.archived ? "Restore" : "Archive"}
        onClick={() => act("/api/category", { id: c.id, archived: !c.archived }, c.archived ? "Category restored" : "Category archived")}>
        {c.archived ? <ArchiveRestore /> : <Archive />}
      </Button>
    </div>
  )
}

export function Categories() {
  const { state, act } = useApp()
  const [name, setName] = useState("")
  const active = state.categories.filter((c) => !c.archived)
  const archived = state.categories.filter((c) => c.archived)
  return (
    <div className="grid w-full max-w-2xl gap-4 lg:gap-6">
      <Card className="[--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle>Categories</CardTitle>
          <CardDescription>What you can track time against, here and in the menu bar.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">{active.map((c) => <Row key={c.id} c={c} />)}</CardContent>
        <CardContent>
          <form className="flex gap-2 border-t pt-5" onSubmit={async (e) => {
            e.preventDefault()
            if (await act("/api/category", { name }, "Category added")) setName("")
          }}>
            <Input aria-label="New category" placeholder="New category" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit"><Plus />Add</Button>
          </form>
        </CardContent>
      </Card>
      {archived.length > 0 && (
        <Card className="[--card-spacing:--spacing(6)]">
          <CardHeader>
            <CardTitle>Archived</CardTitle>
            <CardDescription>Hidden when you start a timer. Past sessions keep them.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">{archived.map((c) => <Row key={c.id} c={c} />)}</CardContent>
        </Card>
      )}
    </div>
  )
}
