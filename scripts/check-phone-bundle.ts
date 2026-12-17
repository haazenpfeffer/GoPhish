/**
 * After `vite build`: makes sure the phone's code holds none of the question
 * bank. A phone only ever learns what the host screen sends it, question by
 * question, so nobody can find the answers by digging through the phone
 * page's files (SPEC.md: "the full bank is never shipped in the /play bundle").
 * The same goes for the host remote's page (/remote), which is a phone too.
 *
 * It follows the build's asset manifest from the phone screen
 * (src/components/play/PlayApp.tsx) and the host remote
 * (src/components/remote/RemoteApp.tsx) through every file they load, then:
 *   1. no file may come from data/questions/ at all, and
 *   2. no file may contain any longer piece of text from any question
 *      (every string of 16 characters or more in data/questions/**.json).
 *
 *   node scripts/check-phone-bundle.ts        (run by `npm run build`)
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const DIST = join(ROOT, 'dist')
const PHONE_ENTRIES = ['src/components/play/PlayApp.tsx', 'src/components/remote/RemoteApp.tsx']
const QUESTIONS = join(ROOT, 'data', 'questions')

interface ManifestEntry {
  file: string
  src?: string
  imports?: string[]
}

const manifest = JSON.parse(readFileSync(join(DIST, 'asset-manifest.json'), 'utf8')) as Record<string, ManifestEntry>
for (const entry of PHONE_ENTRIES) {
  if (!manifest[entry]) {
    console.error(`The build has no ${entry}: has that screen moved? Update scripts/check-phone-bundle.ts.`)
    process.exit(1)
  }
}

// Every file a phone loads before it can run (not the host screen's, which it never loads).
const files = new Set<string>()
const sources: string[] = []
const queue = [...PHONE_ENTRIES]
const seen = new Set<string>()
while (queue.length > 0) {
  const key = queue.pop()!
  if (seen.has(key)) continue
  seen.add(key)
  const entry = manifest[key]
  if (!entry) continue
  files.add(entry.file)
  sources.push(entry.src ?? key)
  queue.push(...(entry.imports ?? []))
}

let problems = 0
for (const source of sources) {
  if (source.startsWith('data/questions/')) {
    problems++
    console.error(`A phone page loads ${source}: question files must only be imported by the host screen.`)
  }
}

/** Every .json file under a folder, including subfolders (generated/). */
function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return jsonFiles(path)
    return name.endsWith('.json') ? [path] : []
  })
}

/** Every string inside a JSON value, however deeply nested. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings)
  return []
}

// JavaScript may store text with escapes, so only plain letters, digits and spaces are compared.
const plain = (text: string) => text.replace(/[^A-Za-z0-9 ]/g, '')
const bank = jsonFiles(QUESTIONS)
const secrets = [...new Set(bank.flatMap((file) => strings(JSON.parse(readFileSync(file, 'utf8')))).map(plain))].filter((text) => text.length >= 16)

for (const file of files) {
  const code = plain(readFileSync(join(DIST, file), 'utf8'))
  for (const secret of secrets) {
    if (code.includes(secret)) {
      problems++
      console.error(`${file} contains question text: "${secret.slice(0, 60)}…"`)
      break
    }
  }
}

if (problems > 0) {
  console.error('\nThe phone pages must not include the question bank. Check what the files in src/components/play and src/components/remote import.')
  process.exit(1)
}
console.log(
  `Phone and remote files hold no question data (${files.size} files checked against ${secrets.length} pieces of text from ${bank.length} question files` +
    `${bank.length === 0 ? '; the bank arrives in milestone 2' : ''}).`,
)

