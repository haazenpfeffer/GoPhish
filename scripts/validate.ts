/**
 * Checks every question in data/questions/ (and data/questions/generated/),
 * and the awards in data/awards.json, and stops with a list of problems if
 * anything is wrong. `npm run build`
 * runs it first, so Netlify never publishes a broken question bank.
 *
 *   npm run validate
 *
 * The checks themselves are in src/questions/validate.ts (and, for setting the
 * questions at your own company, rebrandCheck.ts); the fields are explained in
 * data/SCHEMA.md.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { rebrandProblems } from '../src/questions/rebrandCheck.ts'
import { validateBank, type BankFile } from '../src/questions/validate.ts'
import { checkAwardBook } from '../src/state/awards.ts'

const ROOT = join(import.meta.dirname, '..')
const QUESTIONS = join(ROOT, 'data', 'questions')

/** Every .json file under a folder, including subfolders. */
function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) return jsonFiles(path)
      return name.endsWith('.json') ? [path] : []
    })
}

const files: BankFile[] = []
const problems: string[] = []
for (const path of jsonFiles(QUESTIONS)) {
  const shown = relative(ROOT, path).replaceAll('\\', '/')
  try {
    files.push({ path: shown, data: JSON.parse(readFileSync(path, 'utf8')) })
  } catch (error) {
    // The JSON itself is broken: a missing comma or quote, usually. The message says where.
    problems.push(`${shown}: isn't valid JSON (${(error as Error).message}). Look for a missing comma, quote or bracket near there.`)
  }
}
problems.push(...validateBank(files))
// And every question still works when set at someone's own company (the lobby's Company setting).
problems.push(...rebrandProblems(files))

// The awards' names and descriptions (data/awards.json) are checked here too.
const AWARDS = join(ROOT, 'data', 'awards.json')
try {
  problems.push(...checkAwardBook(JSON.parse(readFileSync(AWARDS, 'utf8'))))
} catch (error) {
  problems.push(`data/awards.json: isn't valid JSON (${(error as Error).message}). Look for a missing comma, quote or bracket near there.`)
}

if (problems.length > 0) {
  console.error(`The question bank and awards have ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n`)
  for (const problem of problems) console.error(`  - ${problem}`)
  console.error('\nFix these and run `npm run validate` again. data/SCHEMA.md explains every field.')
  process.exit(1)
}

// A short summary, so it's easy to see the bank's shape at a glance.
const questions = files.flatMap((f) => (Array.isArray(f.data) ? (f.data as { type: string; difficulty: string; reviewed?: boolean }[]) : []))
const count = (pick: (q: (typeof questions)[number]) => string) => {
  const tally = new Map<string, number>()
  for (const q of questions) tally.set(pick(q), (tally.get(pick(q)) ?? 0) + 1)
  return [...tally].map(([key, n]) => `${key} ${n}`).join(', ')
}
const unreviewed = questions.filter((q) => q.reviewed === false).length
console.log(`The question bank is valid: ${questions.length} questions in ${files.length} files${unreviewed ? ` (${unreviewed} not yet reviewed)` : ''}.`)
if (questions.length > 0) {
  console.log(`  by type: ${count((q) => q.type)}`)
  console.log(`  by difficulty: ${count((q) => q.difficulty)}`)
}
