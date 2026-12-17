import { createContext, useContext } from "react"
import type { DaySession, State } from "./clock"

export type Draft = { id?: number; category_id: number; note: string; start: number; end: number | null }

export type AppContext = {
  state: State
  /** Seconds since the epoch, ticking every second. */
  now: number
  /** Bumps after each change, so pages with their own data reload. */
  version: number
  /** Runs a change on the server. Resolves true when it worked. */
  act: (path: string, body?: object, done?: string, undo?: () => void) => Promise<boolean>
  /** Opens the session dialog, for a new session when no draft is given. */
  edit: (draft?: Draft) => void
  remove: (s: Pick<DaySession, "id">) => Promise<boolean>
}

export const Context = createContext<AppContext | null>(null)
export const useApp = () => useContext(Context)!
