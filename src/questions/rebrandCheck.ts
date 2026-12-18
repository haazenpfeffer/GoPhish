/**
 * Part of `npm run validate`: every question must still work when set at
 * someone's own company (rebrand.ts). Each one is rewritten for two test
 * companies; nothing may still name Bluegrass Freight, and the rewritten
 * question must pass every check a question does (its callouts still point
 * at text that's there, and so on).
 */
import { readCompany } from './company.ts'
import { rebrandQuestion } from './rebrand.ts'
import type { Question } from './schema.ts'
import { type BankFile, categoryOfFile, validateQuestion } from './validate.ts'

/** Reserved for examples, so nothing real is ever named: one with the usual .com, one with .net (whose lookalike swaps in .org). */
const TEST_COMPANIES = [readCompany({ domain: 'example.com', name: 'Example' }), readCompany({ domain: 'example.net', name: 'Example Net' })]

// "bluegras" also catches a name one s short, which the swap can't follow; BGF is the company's initials.
const LEFT_OVER = /bluegras|freigth|\bbgf\b/i

/** Every string in a value, with where it is. */
function* texts(value: unknown, at = ''): Generator<[string, string]> {
  if (typeof value === 'string') yield [at, value]
  else if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* texts(v, `${at}[${i}]`)
  else if (typeof value === 'object' && value !== null) for (const [k, v] of Object.entries(value)) yield* texts(v, at ? `${at}.${k}` : k)
}

/** Problems with setting the bank at another company (questions that fail their own checks are left to those). */
export function rebrandProblems(files: readonly BankFile[]): string[] {
  const problems: string[] = []
  for (const file of files) {
    if (!Array.isArray(file.data)) continue
    const category = categoryOfFile(file.path)
    for (const raw of file.data) {
      if (validateQuestion(raw, file.path, category).length > 0) continue
      const question = raw as Question
      for (const company of TEST_COMPANIES) {
        if (!company) continue
        const moved = rebrandQuestion(question, company)
        for (const [at, text] of texts(moved)) {
          if (LEFT_OVER.test(text)) {
            problems.push(
              `${file.path} ${question.id}: ${at} names Bluegrass Freight in a way that can't be swapped for someone's own company (set at ${company.domain}, it reads “${text}”). data/SCHEMA.md, “Your own company”, lists the ways that can.`,
            )
          }
        }
        for (const problem of validateQuestion(moved, file.path, category)) problems.push(`${problem} (with the questions set at ${company.domain})`)
      }
    }
  }
  return [...new Set(problems)]
}
