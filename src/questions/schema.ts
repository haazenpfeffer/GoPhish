/**
 * The shape of a question, as written in data/questions/<category>.json.
 * data/SCHEMA.md explains every field in plain words, with an example of each type.
 *
 * This file holds only the shape and a few fixed facts about each type. It
 * holds no questions, so the phone may use it too.
 */
import type { CategoryId, Tier } from '../state/rules.ts'

export const QUESTION_TYPES = ['phish-or-legit', 'spot-the-tell', 'header-hunt', 'which-url', 'pop-up', 'scenario', 'rank-it', 'multiple-choice'] as const
export type QuestionType = (typeof QUESTION_TYPES)[number]

export function isQuestionType(value: unknown): value is QuestionType {
  return (QUESTION_TYPES as readonly unknown[]).includes(value)
}

/**
 * How a type's answers work:
 * - "phish-or-legit": two fixed buttons, Phishing and Legit.
 * - "pick": five lettered options. One is right, one is dead wrong (picking it
 *   costs points), and the other three earn nothing.
 * - "order": rank-it's four items, put in order from first to last.
 */
export type OptionKind = 'phish-or-legit' | 'pick' | 'order'

/** Fixed facts about each type: the usual timer, the phone's one-line question, and how its options work. */
export const TYPE_INFO: Record<QuestionType, { label: string; seconds: number; prompt: string; options: OptionKind }> = {
  'phish-or-legit': { label: 'Phish or legit', seconds: 30, prompt: 'Phishing or legit?', options: 'phish-or-legit' },
  'spot-the-tell': { label: 'Spot the tell', seconds: 30, prompt: 'What’s the strongest evidence?', options: 'pick' },
  'header-hunt': { label: 'Header hunt', seconds: 45, prompt: 'Which header line proves it?', options: 'pick' },
  'which-url': { label: 'Which URL?', seconds: 25, prompt: 'Which one is real?', options: 'pick' },
  'pop-up': { label: 'Pop-up', seconds: 30, prompt: 'What do you do next?', options: 'pick' },
  scenario: { label: 'Scenario', seconds: 40, prompt: 'What’s the best next step?', options: 'pick' },
  'rank-it': { label: 'Rank it', seconds: 45, prompt: 'Most to least secure', options: 'order' },
  'multiple-choice': { label: 'Multiple choice', seconds: 20, prompt: 'Pick one', options: 'pick' },
}

/** The letters options are written with: a–e for the five-option types, a–d for rank-it's four items. */
export const OPTION_LETTERS = ['a', 'b', 'c', 'd', 'e'] as const
export type OptionLetter = (typeof OPTION_LETTERS)[number]

/** How many options a type has (none for phish-or-legit, whose two buttons are fixed). */
export const OPTION_COUNT: Record<OptionKind, number> = { 'phish-or-legit': 0, pick: 5, order: 4 }

/** The letters a type's options are written with, in order. */
export function lettersFor(type: QuestionType): OptionLetter[] {
  return OPTION_LETTERS.slice(0, OPTION_COUNT[TYPE_INFO[type].options])
}

/** The two answers of a phish-or-legit question. */
export const VERDICTS = ['phishing', 'legit'] as const
export type Verdict = (typeof VERDICTS)[number]

// ---- Content ------------------------------------------------------------------

/** A link or button in an email. `href` is where it really goes, shown as text only, never as a live link. */
export interface EmailLink {
  text: string
  /** Written defanged (hxxps://lookalike[.]com) unless it's an example.com address: see data/SCHEMA.md. */
  href: string
  /** "button" (a big colored button) or "link" (underlined text). Default: button. */
  style?: 'button' | 'link'
}

export interface EmailAttachment {
  name: string
  /** Shown on the chip, like "212 KB". */
  size?: string
}

/** An email, drawn as an HTML mock-up of a mail client (never a screenshot). */
export interface EmailContent {
  fromName: string
  fromAddress: string
  /** Shown only when it differs from the From address. */
  replyTo?: string
  to?: string
  /** When it arrived, as the mail client would show it ("Friday 4:52 PM"). */
  sent?: string
  subject: string
  /** The yellow "This message came from outside your organization" banner. */
  external?: boolean
  /** Paragraphs, in order. */
  body: string[]
  links?: EmailLink[]
  attachments?: EmailAttachment[]
  /** A QR code in the body (drawn as a picture that can't be scanned), with an optional line under it. */
  qr?: { caption?: string }
  /** An earlier message quoted under the reply, for an email that's part of a thread. */
  quote?: { from: string; sent?: string; text: string }
}

/** What the host screen shows. Which parts a question needs depends on its type (see SCHEMA.md). */
export interface QuestionContent {
  /** A line of context above the mock-up ("You clicked Forgot password 30 seconds ago."). */
  setup?: string
  email?: EmailContent
  /** Raw header lines, for header-hunt. */
  headers?: string[]
  /** A pop-up, fake CAPTCHA or browser locker, for pop-up questions. */
  popup?: PopupContent
  /** A short story card, for scenario questions. */
  scenario?: string
  /** The question itself, for multiple-choice (and any type that needs one written out). */
  question?: string
}

export interface PopupContent {
  /** The look: a full-screen browser locker, a "verify you are human" page, an update banner, or a plain dialog. */
  style: 'locker' | 'captcha' | 'update' | 'dialog'
  title: string
  lines: string[]
  /** Button labels drawn on the pop-up (not clickable). */
  buttons?: string[]
  /** The address bar text, if the pop-up is in a browser. Display text only. */
  address?: string
}

/** One red flag (or, for a legit item, one reason it checks out), pointing at a part of the mock-up. */
export interface Tell {
  /**
   * Where the numbered callout goes: from, replyTo, subject, sent, banner, setup,
   * qr, quote, body:N, link:N, attachment:N (N counts from 1), header:N,
   * option:a…e, popup, line:N (a pop-up's lines) and address (its address bar).
   */
  anchor: string
  text: string
}

export interface Question {
  id: string
  type: QuestionType
  difficulty: Tier
  category: CategoryId
  timerSeconds: number
  /** The one-line question on the phone. Leave it out to use the type's usual one. */
  prompt?: string
  content: QuestionContent
  /** Five options (letters a–e, in order) for most types; four items for rank-it; left out for phish-or-legit. */
  options?: string[]
  /** "phishing" or "legit"; a letter a–e; or for rank-it, all four letters from first to last. */
  answer: string | string[]
  /**
   * The dead wrong option (a letter a–e): the choice that would do real
   * damage. Picking it costs points. Every five-option question has one;
   * phish-or-legit and rank-it never do.
   */
  deadWrong?: string
  tells?: Tell[]
  why: string
  /** Where a statistic in `why` comes from, so it can be checked and updated. */
  source?: string | null
  /** False for generated questions nobody has checked yet: the game skips them unless the lobby says otherwise. */
  reviewed?: boolean
}

/** Turn a defanged address (hxxps://lookalike[.]com) back into the plain text shown on screen. */
export function refang(text: string): string {
  return text.replace(/^hxxp/i, 'http').replaceAll('[.]', '.').replaceAll('[:]', ':')
}

/** Which phish-or-legit verdict, as words. */
export function verdictLabel(verdict: string): string {
  return verdict === 'legit' ? 'Legit' : 'Phishing'
}
