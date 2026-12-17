/**
 * The question bank: every question in data/questions/*.json (and
 * data/questions/generated/), read in when the site is built.
 *
 * Only the host screen imports this file. The phone never does, so the
 * answers never reach a phone's download (scripts/check-phone-bundle.ts
 * checks that after every build).
 *
 * The questions were already checked by `npm run validate` (which the build
 * runs first), so they are used here as they are.
 */
import type { Question } from './schema.ts'

/** A question as the game uses it: `reviewed` is always set (generated questions start unreviewed). */
export type BankQuestion = Question & { reviewed: boolean }

// Vite reads every matching file when it builds the site and hands them over here as one object.
const files = import.meta.glob<Question[]>('../../data/questions/**/*.json', { eager: true, import: 'default' })

export const BANK: readonly BankQuestion[] = Object.entries(files).flatMap(([path, questions]) => {
  const generated = /\/generated\//.test(path)
  return (Array.isArray(questions) ? questions : []).map((q) => ({ ...q, reviewed: q.reviewed ?? !generated }))
})
