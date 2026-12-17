import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useApp, type Draft } from "@/lib/app-context"
import { dur, fromInput, toInput } from "@/lib/clock"
import { Dot } from "./sessions"

export function SessionDialog({ draft, close }: { draft: Draft; close: () => void }) {
  const { state, act, remove } = useApp()
  const startText = toInput(draft.start), endText = draft.end ? toInput(draft.end) : ""
  const [cat, setCat] = useState(draft.category_id)
  const [note, setNote] = useState(draft.note)
  const [from, setFrom] = useState(startText)
  const [to, setTo] = useState(endText)
  const live = draft.id !== undefined && draft.end === null
  // Inputs only hold minutes, so times that were not touched stay exactly as they were.
  const start = from === startText ? draft.start : fromInput(from)
  const end = live ? null : to === endText ? draft.end : fromInput(to)

  async function save(e: FormEvent) {
    e.preventDefault()
    const body = { category_id: cat, note, start, end }
    if (await (draft.id !== undefined
      ? act("/api/session/update", { id: draft.id, ...body }, "Session updated")
      : act("/api/session/add", body, "Session added"))) close()
  }

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{draft.id !== undefined ? "Edit session" : "Add session"}</DialogTitle>
            <DialogDescription>{live ? "Still running" : end && end > start ? `${dur(end - start)} long` : "The end has to be after the start"}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="category">Category</Label>
            <Select value={String(cat)} onValueChange={(v) => setCat(+v)}>
              <SelectTrigger id="category" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent position="popper">
                {state.categories.filter((c) => !c.archived || c.id === draft.category_id).map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}><Dot c={c} />{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="start">Start</Label>
              <Input id="start" required type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="end">End</Label>
              {live ? <Input id="end" disabled value="Still running" />
                : <Input id="end" required type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />}
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="note">Note</Label>
            <Input id="note" maxLength={300} placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            {draft.id !== undefined && (
              <Button type="button" variant="destructive" className="sm:mr-auto"
                onClick={async () => { if (await remove({ id: draft.id! })) close() }}>Delete</Button>
            )}
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
