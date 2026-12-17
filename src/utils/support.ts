/**
 * The donation reminder: a short note that the game is free to play but not
 * free to host, with a link to the Ko-fi page.
 *
 * It is for repeat visitors only: it first comes up on a browser's second
 * visit, then every fifth visit after that (the 7th, 12th, 17th...). Visits are
 * counted in this browser only; nothing is sent anywhere. Once due, a
 * reminder stays due until it has actually been shown, so a visit that never
 * reaches a quiet moment (the end of a game, the join screen) doesn't use it up.
 */

/** Where people can chip in for the game's hosting costs (the same page as GuessHue's and Non-Standard Units'). */
export const SUPPORT_URL = 'https://ko-fi.com/haazenpfeffer'

/** The address without "https://", short enough to type. */
export const SUPPORT_ADDRESS = SUPPORT_URL.replace(/^https?:\/\//, '')

/** What the reminder says, on the host screen and on phones. */
export const SUPPORT_WORDS = {
  title: 'Free to play, not free to host',
  body: 'Gone Phishin’ has no ads, no sign-up and nothing to buy, but keeping it online costs money every month. If your team got something out of it, a small donation on Ko-fi helps keep it running.',
}

/** The first visit that gets a reminder: the second, so a first-timer just plays. */
export const FIRST_REMINDER_VISIT = 2
/** How many visits pass between reminders after that. */
export const VISITS_PER_REMINDER = 5

export interface VisitLog {
  /** How many times the site has been opened in this browser. */
  loads: number
  /** A reminder is waiting to be shown. */
  due: boolean
}

export const NO_VISITS: VisitLog = { loads: 0, due: false }

/** Whether this visit (counted from 1) is one that brings a reminder. */
export function isReminderVisit(loads: number): boolean {
  return loads >= FIRST_REMINDER_VISIT && (loads - FIRST_REMINDER_VISIT) % VISITS_PER_REMINDER === 0
}

/** One more visit. */
export function afterVisit(log: VisitLog): VisitLog {
  const loads = log.loads + 1
  return { loads, due: log.due || isReminderVisit(loads) }
}

/** The reminder has been shown; nothing is due again until the next reminder visit. */
export function afterReminder(log: VisitLog): VisitLog {
  return { ...log, due: false }
}

/** Make sense of whatever was stored; anything odd counts as no visits yet. */
export function readVisitLog(value: unknown): VisitLog {
  if (typeof value !== 'object' || value === null) return NO_VISITS
  const log = value as Partial<VisitLog>
  if (typeof log.loads !== 'number' || !Number.isInteger(log.loads) || log.loads < 0) return NO_VISITS
  return { loads: log.loads, due: log.due === true }
}

// ---- kept in the browser -----------------------------------------------------

const KEY = 'gone-phishin:visits:v1'

// Storage can be full, blocked or missing (private windows). The reminder
// then simply never comes up; the game is unaffected.
function load(): VisitLog {
  try {
    return readVisitLog(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return NO_VISITS
  }
}

function save(log: VisitLog): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(log))
  } catch {
    // nothing useful to do
  }
}

let counted = false

/** Count this visit. Safe to call more than once: a page load is only ever counted once. */
export function countVisit(): void {
  if (counted) return
  counted = true
  save(afterVisit(load()))
}

export function isReminderDue(): boolean {
  return load().due
}

export function markReminderShown(): void {
  save(afterReminder(load()))
}
