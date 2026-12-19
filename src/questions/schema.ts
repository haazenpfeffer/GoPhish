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
  'spot-the-tell': { label: 'Spot the red flag', seconds: 30, prompt: 'What’s the biggest red flag?', options: 'pick' },
  'header-hunt': { label: 'Header hunt', seconds: 45, prompt: 'Which header line is the red flag?', options: 'pick' },
  'which-url': { label: 'Which URL?', seconds: 25, prompt: 'Which one is real?', options: 'pick' },
  'pop-up': { label: 'Pop-up', seconds: 30, prompt: 'What do you do next?', options: 'pick' },
  scenario: { label: 'Scenario', seconds: 40, prompt: 'What’s the best next step?', options: 'pick' },
  'rank-it': { label: 'Rank it', seconds: 45, prompt: 'Rank from most to least secure', options: 'order' },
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
  /**
   * Multiple-choice only: five pictures to pick from, in the same order as the
   * options (which become their short names, for the phones' buttons and the
   * reveal). Each is drawn as a small mock-up: a text message, an inbox row, a
   * sign-in window or a chat request.
   */
  pictures?: Picture[]
  /**
   * An example of the thing the question is about, drawn with it so nobody
   * has to picture it: the browser window for "the padlock in the address
   * bar", the incoming call for "caller ID". Multiple-choice and rank-it.
   * A multiple-choice question with a screen lists its options beside the
   * timer, like a pop-up question.
   *
   * Phish-or-legit too, in place of an email: the text message, chat
   * request, sign-in page, approval or prompt to judge (never a call: caller
   * ID alone can't settle it). Its tells point at the parts by name
   * ("screen:link"; see `SCREEN_PARTS`), and it rings nothing (`point`).
   */
  screen?: Screen
}

/** The looks a picture can have (see `Picture`). */
export const PICTURE_LOOKS = ['text', 'inbox', 'signin', 'chat', 'call', 'approval', 'prompt'] as const
export type PictureLook = (typeof PICTURE_LOOKS)[number]

/**
 * The part of a screen to ring while the question is up, by look: the
 * padlock in a sign-in window's address bar, a chat's External label, a
 * call's name and number, or a prompt's list of what it asks for.
 */
export const SCREEN_POINTS = { signin: ['padlock'], chat: ['external'], call: ['caller'], prompt: ['lines'] } as const satisfies Partial<Record<PictureLook, readonly string[]>>
export type ScreenPoint = (typeof SCREEN_POINTS)[keyof typeof SCREEN_POINTS][number]

/** A question's example screen: one picture, and the part of it to ring. */
export type Screen = Picture & { point?: ScreenPoint }

/**
 * The parts of a screen a callout can point at, by look: a tell anchored
 * "screen:link" rings a text message's link. (A part the screen leaves
 * out, like a sign-in page with no note, can't be pointed at.)
 */
export const SCREEN_PARTS = {
  text: ['from', 'text', 'link'],
  inbox: ['from', 'subject', 'preview'],
  signin: ['address', 'title', 'note'],
  chat: ['name', 'org', 'external', 'text', 'link'],
  call: ['caller', 'label'],
  approval: ['title', 'account', 'note'],
  prompt: ['address', 'title', 'note', 'lines', 'buttons'],
} as const satisfies Record<PictureLook, readonly string[]>

/** The looks a phish-or-legit question can show in place of an email. */
export const VERDICT_LOOKS = ['text', 'inbox', 'signin', 'chat', 'approval', 'prompt'] as const satisfies readonly PictureLook[]

/** A picture answer, drawn as a small mock-up (never a screenshot, never a real logo). */
export type Picture =
  /**
   * A text message on a phone: who it's from (a name, a short code or a
   * made-up 555-01xx number), what it says, and a link under it (written
   * defanged; shown as text, never a real link).
   */
  | { look: 'text'; from: string; text: string; link?: string }
  /** One row of an inbox: the sender's name, the subject, a line of the message, and when it came. */
  | { look: 'inbox'; from: string; subject: string; preview?: string; time?: string }
  /** A browser window on a sign-in page: its address (written defanged), its heading, and a line under it. */
  | { look: 'signin'; address: string; title: string; note?: string }
  /** A chat request (as in Teams): who sent it, their organization, the "External" label, the first message, and a link in it (written defanged). */
  | { look: 'chat'; name: string; org?: string; external?: boolean; text: string; link?: string }
  /** An incoming call on a phone: the name and number caller ID shows, and a line above them ("Mobile", "Incoming call"). */
  | { look: 'call'; name: string; number: string; label?: string }
  /** A sign-in approval on a phone: its heading, the account, and a line under it. Deny and Approve are drawn under them. */
  | { look: 'approval'; title: string; account: string; note?: string }
  /** A box in a browser asking for something: its address (written defanged, optional), heading, a line under it, what it asks for (a list) and its buttons. */
  | { look: 'prompt'; address?: string; title: string; note?: string; lines: string[]; buttons?: string[] }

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

/**
 * A later part of a scenario told in stages (see `Question.stages`). It goes
 * on with the same story: it starts with what you did at the last part (that
 * part's right answer), then says what happens next.
 */
export interface ScenarioStage {
  scenario: string
  /** The one-line question on the phone. Leave it out to use the scenario's usual one. */
  prompt?: string
  /** Five options, as for any scenario. */
  options: string[]
  answer: string
  deadWrong: string
  why: string
}

/** The most parts a scenario in stages may have, the first included. */
export const MAX_STORY_PARTS = 3

/** A question's discussion points: at most this many, each at most DISCUSS_LENGTH characters. */
export const MAX_DISCUSS = 3
export const DISCUSS_LENGTH = 160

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
  /**
   * Which-url and multiple-choice only: the question asks which option is the
   * fake one ("Which one is fake?"), and the other four are real. Like
   * phish-or-legit, it has no dead wrong pick: no wrong answer does more harm
   * than another.
   */
  impostor?: boolean
  /**
   * Scenarios only: what happens next, part by part. A scenario with stages is
   * a story in two or three parts (this question is the first), played as
   * questions in a row, each with its own answer, reveal and points.
   */
  stages?: ScenarioStage[]
  /**
   * Discussion points: one to three short, open questions for the instructor
   * to put to the room after the reveal, when the lobby's "Discussion points"
   * is on. For a story, they come after its last part.
   */
  discuss?: string[]
}

/** Turn a defanged address (hxxps://lookalike[.]com) back into the plain text shown on screen. */
export function refang(text: string): string {
  return text.replace(/^hxxp/i, 'http').replaceAll('[.]', '.').replaceAll('[:]', ':')
}

/** Which phish-or-legit verdict, as words. */
export function verdictLabel(verdict: string): string {
  return verdict === 'legit' ? 'Legit' : 'Phishing'
}
