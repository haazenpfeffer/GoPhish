/**
 * Checks the question bank (`npm run validate`, also run by `npm run build`,
 * so a broken question can never reach the live site). Each problem comes
 * back as a sentence naming the file, the question and what to fix, written
 * for someone editing the JSON by hand.
 *
 * What it checks (SPEC.md, "Data files"): every required field, a known type,
 * difficulty and category, exactly one correct answer (a full order for
 * rank-it), five options (or rank-it's four items) and a dead wrong pick where the type needs them, a non-empty why, callouts
 * that point at something that exists, a scenario's later stages (two or
 * three parts in all, each with five options, an answer, a dead wrong pick
 * and a why), discussion points (one to three short lines), no misspelled field names, and no live
 * links to real sites in any address field (link destinations, a pop-up's address
 * bar, which-url options).
 *
 * Plain TypeScript with no imports of data, so `node scripts/validate.ts` can run it directly.
 */
import { CATEGORY_IDS, TIERS } from '../state/rules.ts'
import { DISCUSS_LENGTH, isQuestionType, lettersFor, MAX_DISCUSS, MAX_STORY_PARTS, OPTION_LETTERS, type OptionLetter, PICTURE_LOOKS, type PictureLook, SCREEN_PARTS, SCREEN_POINTS, TYPE_INFO, VERDICT_LOOKS, VERDICTS } from './schema.ts'

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)

const QUESTION_FIELDS = ['id', 'type', 'difficulty', 'category', 'timerSeconds', 'prompt', 'content', 'options', 'answer', 'deadWrong', 'tells', 'why', 'source', 'reviewed', 'stages', 'impostor', 'discuss']
const STAGE_FIELDS = ['scenario', 'prompt', 'options', 'answer', 'deadWrong', 'why']
/** The ids a story's later parts get when dealt (see toCards in src/state/deck.ts): the story's id, then -p2, -p3. */
const PART_ID = /-p\d+$/
const CONTENT_FIELDS = ['setup', 'email', 'headers', 'popup', 'scenario', 'question', 'pictures', 'screen']
/** Each picture look's fields: the ones it must have, then the ones it may have. */
const PICTURE_FIELDS: Record<PictureLook, { needs: string[]; may: string[] }> = {
  text: { needs: ['from', 'text'], may: ['link'] },
  inbox: { needs: ['from', 'subject'], may: ['preview', 'time'] },
  signin: { needs: ['address', 'title'], may: ['note'] },
  chat: { needs: ['name', 'text'], may: ['org', 'external', 'link'] },
  call: { needs: ['name', 'number'], may: ['label'] },
  approval: { needs: ['title', 'account'], may: ['note'] },
  prompt: { needs: ['title', 'lines'], may: ['address', 'note', 'buttons'] },
}
/** Picture fields that aren't plain text: true or false, or a list of lines. */
const PICTURE_FIELD_KINDS: Record<string, 'flag' | 'list'> = { external: 'flag', lines: 'list', buttons: 'list' }
const EMAIL_FIELDS = ['fromName', 'fromAddress', 'replyTo', 'to', 'sent', 'subject', 'external', 'body', 'links', 'attachments', 'qr', 'quote']
const POPUP_FIELDS = ['style', 'title', 'lines', 'buttons', 'address']
const POPUP_STYLES = ['locker', 'captcha', 'update', 'dialog']

/** Field names that aren't in the list: almost always a typo ("anwser"), which would otherwise be ignored. */
function unknownFields(value: Json, allowed: readonly string[], where: string, problems: string[]) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) problems.push(`${where}: unknown field "${key}" (a typo? The fields are: ${allowed.join(', ')}).`)
  }
}

/**
 * Domains that are safe to leave as live links: the ones set aside for
 * examples (example.com, example.net, example.org and anything ending .example).
 */
function isExampleHost(host: string): boolean {
  return /(^|\.)example\.(com|net|org)$/i.test(host) || /\.example$/i.test(host)
}

/**
 * An address shown in a mock-up (a link's real destination, a browser's
 * address bar). It is only ever drawn as text, but it must not be a live link
 * in the data either: someone ctrl-clicking it in an editor, or pasting it
 * into an email, would end up on a lookalike site. So a real-looking address
 * is written "defanged": hxxps://lookalike[.]com/login. The game shows it as
 * https://lookalike.com/login.
 */
function checkAddress(value: unknown, where: string, problems: string[]) {
  if (!isText(value)) {
    problems.push(`${where}: needs an address.`)
    return
  }
  if (/[\s<>"]/.test(value)) {
    problems.push(`${where}: "${value}" has a space or a < > " in it. Write just the address.`)
    return
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(value)?.[1]?.toLowerCase()
  if (scheme && !['http', 'https', 'hxxp', 'hxxps'].includes(scheme)) {
    problems.push(`${where}: "${value}" starts with "${scheme}:". Only web addresses (written hxxp:// or hxxps://) are allowed.`)
    return
  }
  if (scheme === 'http' || scheme === 'https') {
    const host = /^https?:\/\/([^/:?#]+)/i.exec(value)?.[1] ?? ''
    if (!isExampleHost(host)) {
      const defanged = value.replace(/^http/i, 'hxxp').replace(host, host.replaceAll('.', '[.]'))
      problems.push(`${where}: "${value}" is a live link. Write it defanged, as "${defanged}" (the game still shows it normally).`)
    }
  }
}

/**
 * A which-url option: a web address with or without https:// in front
 * ("login[.]microsoftonline[.]com"). Like any address, it is written defanged
 * unless it's an example.com-family address.
 */
function checkOptionAddress(value: string, where: string, problems: string[]) {
  if (/\s/.test(value)) {
    problems.push(`${where}: "${value}" has a space in it. A which-url option is just an address.`)
    return
  }
  const host = /^(?:[a-z]+:\/\/)?([^/?#]+)/i.exec(value)?.[1] ?? ''
  const live = host.replaceAll('[.]', '').includes('.')
  if (live && !isExampleHost(host)) {
    const defanged = value.replace(/^http/i, 'hxxp').replace(host, host.replaceAll('[.]', '.').replaceAll('.', '[.]'))
    problems.push(`${where}: "${value}" is written as a live address. Write it defanged, as "${defanged}" (the game still shows it normally).`)
  }
}

/** No HTML link or script markup in any text: everything is shown as plain text, so markup would only be a trap. */
function checkPlainText(value: unknown, where: string, problems: string[]) {
  if (typeof value === 'string') {
    if (/<\s*(a|script|iframe|img)\b|\bhref\s*=|javascript:/i.test(value)) problems.push(`${where}: contains HTML or a script. Write plain text only.`)
  } else if (Array.isArray(value)) value.forEach((item, i) => checkPlainText(item, `${where}[${i}]`, problems))
  else if (isRecord(value)) for (const [key, item] of Object.entries(value)) checkPlainText(item, `${where}.${key}`, problems)
}

function checkEmail(email: unknown, where: string, problems: string[]) {
  if (!isRecord(email)) {
    problems.push(`${where}: needs "content.email", the email to show.`)
    return
  }
  unknownFields(email, EMAIL_FIELDS, where, problems)
  for (const field of ['fromName', 'fromAddress', 'subject']) {
    if (!isText(email[field])) problems.push(`${where}: needs "${field}".`)
  }
  for (const field of ['replyTo', 'to', 'sent']) {
    if (email[field] !== undefined && !isText(email[field])) problems.push(`${where}: "${field}" should be text (or left out).`)
  }
  if (email.external !== undefined && typeof email.external !== 'boolean') problems.push(`${where}: "external" should be true or false.`)
  if (!Array.isArray(email.body) || !email.body.every(isText)) problems.push(`${where}: "body" should be a list of paragraphs (text).`)
  else if (email.body.length === 0 && email.qr === undefined) problems.push(`${where}: "body" is empty. Add at least one paragraph (or a QR code).`)
  if (email.links !== undefined) {
    if (!Array.isArray(email.links)) problems.push(`${where}: "links" should be a list.`)
    else
      email.links.forEach((link, i) => {
        const at = `${where} link ${i + 1}`
        if (!isRecord(link)) return problems.push(`${at}: should have "text" and "href".`)
        unknownFields(link, ['text', 'href', 'style'], at, problems)
        if (!isText(link.text)) problems.push(`${at}: needs "text", what the link or button says.`)
        checkAddress(link.href, `${at} href`, problems)
        if (link.style !== undefined && link.style !== 'button' && link.style !== 'link') problems.push(`${at}: "style" should be "button" or "link".`)
      })
  }
  if (email.attachments !== undefined) {
    if (!Array.isArray(email.attachments)) problems.push(`${where}: "attachments" should be a list.`)
    else
      email.attachments.forEach((file, i) => {
        const at = `${where} attachment ${i + 1}`
        if (!isRecord(file) || !isText(file.name)) return problems.push(`${at}: needs a "name" (the file name).`)
        unknownFields(file, ['name', 'size'], at, problems)
        if (file.size !== undefined && !isText(file.size)) problems.push(`${at}: "size" should be text, like "212 KB".`)
      })
  }
  if (email.qr !== undefined) {
    if (!isRecord(email.qr)) problems.push(`${where}: "qr" should be {} or { "caption": "…" }.`)
    else {
      unknownFields(email.qr, ['caption'], `${where} qr`, problems)
      if (email.qr.caption !== undefined && !isText(email.qr.caption)) problems.push(`${where}: the QR code's "caption" should be text.`)
    }
  }
  if (email.quote !== undefined) {
    if (!isRecord(email.quote) || !isText(email.quote.from) || !isText(email.quote.text)) problems.push(`${where}: "quote" needs "from" and "text".`)
    else unknownFields(email.quote, ['from', 'sent', 'text'], `${where} quote`, problems)
  }
}

function checkPopup(popup: unknown, where: string, problems: string[]) {
  if (!isRecord(popup)) {
    problems.push(`${where}: needs "content.popup", the pop-up to show.`)
    return
  }
  unknownFields(popup, POPUP_FIELDS, where, problems)
  if (!POPUP_STYLES.includes(popup.style as string)) problems.push(`${where}: "style" should be one of ${POPUP_STYLES.join(', ')}.`)
  if (!isText(popup.title)) problems.push(`${where}: needs a "title".`)
  if (!isTextList(popup.lines) || popup.lines.length === 0) problems.push(`${where}: "lines" should be a list of at least one line of text.`)
  if (popup.buttons !== undefined && !isTextList(popup.buttons)) problems.push(`${where}: "buttons" should be a list of button labels.`)
  if (popup.address !== undefined) checkAddress(popup.address, `${where} address`, problems)
}

/** Whether a callout's anchor points at a part of this question's mock-up that exists. */
function anchorExists(anchor: string, q: Json): boolean {
  const content = isRecord(q.content) ? q.content : {}
  const email = isRecord(content.email) ? content.email : null
  const count = (list: unknown) => (Array.isArray(list) ? list.length : 0)
  const popup = isRecord(content.popup) ? content.popup : null
  const numbered = /^(body|link|attachment|header|line):([1-9]\d*)$/.exec(anchor)
  if (numbered) {
    const n = Number(numbered[2])
    const lists = { body: email?.body, link: email?.links, attachment: email?.attachments, header: content.headers, line: popup?.lines }
    return n <= count(lists[numbered[1] as keyof typeof lists])
  }
  const option = /^option:([a-e])$/.exec(anchor)
  if (option) return Array.isArray(q.options) && OPTION_LETTERS.indexOf(option[1] as OptionLetter) < q.options.length
  const part = /^screen:([a-z]+)$/.exec(anchor)?.[1]
  if (part) {
    const screen = isRecord(content.screen) && isPictureLook(content.screen.look) ? content.screen : null
    if (!screen || !(SCREEN_PARTS[screen.look as PictureLook] as readonly string[]).includes(part)) return false
    if (part === 'caller') return true
    return part === 'external' ? screen.external === true : screen[part] !== undefined
  }
  switch (anchor) {
    case 'from':
    case 'subject':
      return email !== null
    case 'replyTo':
    case 'sent':
    case 'qr':
    case 'quote':
      return email?.[anchor] !== undefined
    case 'banner':
      return email?.external === true
    case 'address':
      return popup?.address !== undefined
    case 'setup':
    case 'popup':
    case 'scenario':
    case 'question':
    case 'screen':
      return content[anchor] !== undefined
    default:
      return false
  }
}

/** Every problem with one question. `category` is the category its file is for. */
export function validateQuestion(raw: unknown, file: string, category: string | null): string[] {
  const problems: string[] = []
  if (!isRecord(raw)) return [`${file}: every item in the list should be a question, written { … }.`]
  const q = raw
  const where = `${file} ${isText(q.id) ? q.id : '(no id)'}`
  unknownFields(q, QUESTION_FIELDS, where, problems)

  if (!isText(q.id) || !/^[A-Za-z0-9-]{2,24}$/.test(q.id)) problems.push(`${where}: needs an "id" of letters, digits and dashes, like "P09".`)
  if (!isQuestionType(q.type)) problems.push(`${where}: "type" should be one of ${Object.keys(TYPE_INFO).join(', ')}.`)
  if (!(TIERS as readonly unknown[]).includes(q.difficulty)) problems.push(`${where}: "difficulty" should be easy, medium or hard.`)
  if (!(CATEGORY_IDS as readonly unknown[]).includes(q.category)) problems.push(`${where}: "category" should be one of ${CATEGORY_IDS.join(', ')}.`)
  else if (category && q.category !== category) problems.push(`${where}: its category is "${String(q.category)}", but it's in the file for "${category}". Move it to data/questions/${String(q.category)}.json.`)
  if (!Number.isInteger(q.timerSeconds) || (q.timerSeconds as number) < 10 || (q.timerSeconds as number) > 120) {
    problems.push(`${where}: "timerSeconds" should be a whole number from 10 to 120.`)
  }
  if (q.prompt !== undefined && (!isText(q.prompt) || q.prompt.length > 90)) problems.push(`${where}: "prompt" should be one short line (90 characters at most).`)
  if (!isText(q.why)) problems.push(`${where}: needs a "why": one or two sentences the reveal shows.`)
  if (q.source !== undefined && q.source !== null && !(isText(q.source) && /^https:\/\/\S+$/.test(q.source))) {
    problems.push(`${where}: "source" should be an https:// address (or null).`)
  }
  if (q.reviewed !== undefined && typeof q.reviewed !== 'boolean') problems.push(`${where}: "reviewed" should be true or false.`)
  if (q.stages !== undefined) checkStages(q, where, problems)
  if (q.discuss !== undefined && (!isTextList(q.discuss) || q.discuss.length === 0 || q.discuss.length > MAX_DISCUSS || q.discuss.some((d) => d.length > DISCUSS_LENGTH))) {
    problems.push(`${where}: "discuss" should list one to ${MAX_DISCUSS} discussion points, each one short line (${DISCUSS_LENGTH} characters at most).`)
  }
  checkPlainText(q, where, problems)

  const content = isRecord(q.content) ? q.content : null
  if (!content) problems.push(`${where}: needs "content", what the host screen shows.`)
  else {
    unknownFields(content, CONTENT_FIELDS, `${where} content`, problems)
    if (content.setup !== undefined && !isText(content.setup)) problems.push(`${where}: "setup" should be text.`)
    switch (q.type) {
      case 'phish-or-legit':
        // An email, or a screen in its place (a text, a chat, a sign-in page…): one of the two.
        if (content.screen === undefined) checkEmail(content.email, `${where} email`, problems)
        else if (content.email !== undefined) problems.push(`${where}: a phish-or-legit question shows an email or a screen, not both. Remove one.`)
        break
      case 'spot-the-tell':
        checkEmail(content.email, `${where} email`, problems)
        break
      case 'header-hunt':
        if (!isTextList(content.headers) || content.headers.length < 3 || content.headers.length > 12) problems.push(`${where}: "content.headers" should be a list of 3 to 12 header lines.`)
        break
      case 'pop-up':
        checkPopup(content.popup, `${where} popup`, problems)
        break
      case 'scenario':
        if (!isText(content.scenario)) problems.push(`${where}: needs "content.scenario", the story to show (2–4 sentences).`)
        break
      case 'multiple-choice':
        if (!isText(content.question)) problems.push(`${where}: needs "content.question", the question to show.`)
        break
    }
    if (content.email !== undefined && q.type !== 'phish-or-legit' && q.type !== 'spot-the-tell') checkEmail(content.email, `${where} email`, problems)
    if (content.pictures !== undefined) checkPictures(content.pictures, q.type, `${where} pictures`, problems)
    if (content.screen !== undefined) checkScreen(content, q.type, `${where} screen`, problems)
  }

  // Options and the answer.
  if (isQuestionType(q.type)) {
    const kind = TYPE_INFO[q.type].options
    const letters = lettersFor(q.type) as readonly unknown[]
    const count = letters.length === 5 ? 'five' : 'four'
    if (kind === 'phish-or-legit') {
      if (q.options !== undefined) problems.push(`${where}: a phish-or-legit question has no "options" (they're always Phishing and Legit). Remove the field.`)
      if (!(VERDICTS as readonly unknown[]).includes(q.answer)) problems.push(`${where}: "answer" should be "phishing" or "legit".`)
    } else {
      if (!isTextList(q.options) || q.options.length !== letters.length) problems.push(`${where}: needs exactly ${count} "options".`)
      else if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== letters.length) problems.push(`${where}: two of the options are the same.`)
      else if (q.type === 'which-url') q.options.forEach((o, i) => checkOptionAddress(o, `${where} option ${OPTION_LETTERS[i]}`, problems))
      if (kind === 'order') {
        const order = q.answer
        const full = Array.isArray(order) && order.length === letters.length && new Set(order).size === letters.length && order.every((l) => letters.includes(l))
        if (!full) problems.push(`${where}: "answer" should list all four letters in the right order, like ["b", "d", "a", "c"].`)
      } else if (!letters.includes(q.answer)) {
        problems.push(`${where}: "answer" should be one letter, "a" to "e" (the options in order).`)
      }
    }
    // The dead wrong option: every five-option question has one (except one that asks for the impostor), and nothing else does.
    if (q.impostor !== undefined && (q.impostor !== true || (q.type !== 'which-url' && q.type !== 'multiple-choice'))) {
      problems.push(`${where}: "impostor" is only for which-url and multiple-choice questions, written "impostor": true.`)
    }
    if (kind === 'pick' && q.impostor === true) {
      if (q.deadWrong !== undefined) problems.push(`${where}: a question that asks for the impostor has no "deadWrong" (the other four are all real). Remove the field.`)
    } else if (kind === 'pick') {
      if (!letters.includes(q.deadWrong)) problems.push(`${where}: needs "deadWrong", the letter ("a" to "e") of the option that would do real damage. Picking it costs points.`)
      else if (q.deadWrong === q.answer) problems.push(`${where}: "deadWrong" can't be the right answer.`)
    } else if (q.deadWrong !== undefined) {
      problems.push(`${where}: only questions with five options have a "deadWrong" answer (not ${q.type}). Remove the field.`)
    }
  }

  // Callouts.
  const needsTells = q.type === 'phish-or-legit' || q.type === 'spot-the-tell'
  if (q.tells === undefined) {
    if (needsTells) problems.push(`${where}: needs "tells", the numbered callouts the reveal draws on the email.`)
  } else if (!Array.isArray(q.tells)) problems.push(`${where}: "tells" should be a list.`)
  else {
    if (needsTells && q.tells.length === 0) problems.push(`${where}: needs at least one entry in "tells".`)
    q.tells.forEach((tell, i) => {
      const at = `${where} tell ${i + 1}`
      if (!isRecord(tell) || !isText(tell.anchor) || !isText(tell.text)) return problems.push(`${at}: needs "anchor" and "text".`)
      unknownFields(tell, ['anchor', 'text'], at, problems)
      if (!anchorExists(tell.anchor, q)) problems.push(`${at}: the anchor "${tell.anchor}" doesn't point at anything in this question (see data/SCHEMA.md for the anchors).`)
    })
  }
  return problems
}

/** Five pictures to pick from (multiple-choice only), one per option, each a known look with its fields. */
function checkPictures(pictures: unknown, type: unknown, where: string, problems: string[]) {
  if (type !== 'multiple-choice') {
    problems.push(`${where}: only a multiple-choice question can have "pictures". Remove the field.`)
    return
  }
  if (!Array.isArray(pictures) || pictures.length !== 5) {
    problems.push(`${where}: should be a list of five pictures, one for each option, in the same order.`)
    return
  }
  pictures.forEach((picture, i) => checkPicture(picture, `${where} ${OPTION_LETTERS[i]}`, problems))
}

/** One picture: a known look, with the fields that look needs (and no others). */
function checkPicture(picture: unknown, at: string, problems: string[], extra: readonly string[] = []): picture is Json {
  const look = isRecord(picture) && isPictureLook(picture.look) ? PICTURE_FIELDS[picture.look] : undefined
  if (!isRecord(picture) || !look) {
    problems.push(`${at}: needs a "look": ${PICTURE_LOOKS.join(', ')}.`)
    return false
  }
  unknownFields(picture, ['look', ...look.needs, ...look.may, ...extra], at, problems)
  for (const field of [...look.needs, ...look.may]) {
    const value = picture[field]
    if (value === undefined) {
      if (look.needs.includes(field)) problems.push(`${at}: needs "${field}".`)
      continue
    }
    const kind = PICTURE_FIELD_KINDS[field]
    if (kind === 'flag' && typeof value !== 'boolean') problems.push(`${at}: "${field}" should be true or false.`)
    else if (kind === 'list' && (!isTextList(value) || value.length === 0 || value.length > 4)) problems.push(`${at}: "${field}" should be a list of one to four lines.`)
    else if (!kind && !isText(value)) problems.push(`${at}: "${field}" should be text.`)
  }
  if ((picture.look === 'signin' || picture.look === 'prompt') && picture.address !== undefined) checkAddress(picture.address, `${at} address`, problems)
  // A link in a text or chat: an address, with or without https:// in front, and never a live one.
  if (picture.link !== undefined && isText(picture.link)) {
    checkAddress(picture.link, `${at} link`, problems)
    if (!/^[a-z]+:/i.test(picture.link)) checkOptionAddress(picture.link, `${at} link`, problems)
  }
  // A real number could ring someone: 555-0100 to 555-0199 are set aside for made-up ones.
  if (picture.look === 'call' && isText(picture.number) && !/555-01\d\d$/.test(picture.number.trim())) {
    problems.push(`${at}: "${picture.number}" could be someone's real number. Use a made-up one ending 555-0100 to 555-0199, like "(859) 555-0100".`)
  }
  for (const [field, value] of Object.entries(picture)) {
    if (field === 'number' || !isText(value)) continue
    for (const number of value.match(PHONE_NUMBER) ?? []) {
      if (!/555[ .-]?01\d\d$/.test(number)) problems.push(`${at}: "${number}" in "${field}" could be someone's real number. Use a made-up one ending 555-0100 to 555-0199.`)
    }
  }
  return true
}

/** A phone number written out in text (ten digits, with or without a 1 in front). */
const PHONE_NUMBER = /(?:\+?1[ .-]?)?\(?\b\d{3}\)?[ .-]?\d{3}[ .-]\d{4}\b/g

const isPictureLook = (value: unknown): value is PictureLook => (PICTURE_LOOKS as readonly unknown[]).includes(value)

/**
 * A question's example screen (multiple-choice and rank-it): one picture of
 * the thing the question is about, and if it says so, the part of it to ring.
 */
function checkScreen(content: Json, type: unknown, where: string, problems: string[]) {
  if (type !== 'multiple-choice' && type !== 'rank-it' && type !== 'phish-or-legit') {
    problems.push(`${where}: only a multiple-choice, rank-it or phish-or-legit question can have a "screen". Remove the field.`)
    return
  }
  if (content.pictures !== undefined) problems.push(`${where}: a question with picture answers has no "screen" too (the pictures are what the room looks at). Remove one.`)
  const screen = content.screen
  if (!checkPicture(screen, where, problems, ['point'])) return
  if (type === 'phish-or-legit') {
    if (!(VERDICT_LOOKS as readonly unknown[]).includes(screen.look)) {
      problems.push(`${where}: a phish-or-legit screen should be one of ${VERDICT_LOOKS.join(', ')} (a call's caller ID alone can't show whether it's phishing).`)
    }
    // Ringing a part would point at the tell before anyone answers.
    if (screen.point !== undefined) problems.push(`${where}: a phish-or-legit screen rings nothing ("point" would give the answer away). Remove the field.`)
    return
  }
  if (screen.point === undefined) return
  const points: readonly string[] = SCREEN_POINTS[screen.look as keyof typeof SCREEN_POINTS] ?? []
  if (!points.includes(String(screen.point))) {
    problems.push(`${where}: "point" ${points.length ? `for a ${String(screen.look)} screen should be ${points.map((p) => `"${p}"`).join(' or ')}` : `can't be used on a ${String(screen.look)} screen (there's nothing in it to ring)`}.`)
  } else if (screen.point === 'padlock' && !/^h(tt|xx)ps:/i.test(String(screen.address))) {
    problems.push(`${where}: a padlock is only drawn for an https address (hxxps://…), so there's nothing to ring.`)
  } else if (screen.point === 'external' && screen.external !== true) {
    problems.push(`${where}: "point": "external" rings the External label, so the screen needs "external": true.`)
  }
}

/**
 * A scenario told in stages: `stages` lists the parts after the first (one or
 * two of them), each a scenario of its own with five options, an answer, a
 * dead wrong pick and a why.
 */
function checkStages(q: Json, where: string, problems: string[]) {
  if (q.type !== 'scenario') {
    problems.push(`${where}: only a scenario can have "stages". Remove the field.`)
    return
  }
  const most = MAX_STORY_PARTS - 1
  if (!Array.isArray(q.stages) || q.stages.length === 0 || q.stages.length > most) {
    problems.push(`${where}: "stages" should list one or two later parts (a story has ${MAX_STORY_PARTS} parts at most).`)
    return
  }
  // The later parts are dealt with ids of their own: this one plus "-p2", "-p3", which must still fit the id rules.
  if (isText(q.id) && q.id.length > 21) problems.push(`${where}: a story's id should be 21 characters at most (its parts add "-p2", "-p3").`)
  const letters = OPTION_LETTERS as readonly unknown[]
  q.stages.forEach((stage, i) => {
    const at = `${where} stage ${i + 2}`
    if (!isRecord(stage)) return problems.push(`${at}: should be a part of the story, written { … }.`)
    unknownFields(stage, STAGE_FIELDS, at, problems)
    if (!isText(stage.scenario)) problems.push(`${at}: needs "scenario", what happens next.`)
    if (stage.prompt !== undefined && (!isText(stage.prompt) || stage.prompt.length > 90)) problems.push(`${at}: "prompt" should be one short line (90 characters at most).`)
    if (!isTextList(stage.options) || stage.options.length !== 5) problems.push(`${at}: needs exactly five "options".`)
    else if (new Set(stage.options.map((o) => o.trim().toLowerCase())).size !== 5) problems.push(`${at}: two of the options are the same.`)
    if (!letters.includes(stage.answer)) problems.push(`${at}: "answer" should be one letter, "a" to "e" (the options in order).`)
    if (!letters.includes(stage.deadWrong)) problems.push(`${at}: needs "deadWrong", the letter ("a" to "e") of the option that would do real damage. Picking it costs points.`)
    else if (stage.deadWrong === stage.answer) problems.push(`${at}: "deadWrong" can't be the right answer.`)
    if (!isText(stage.why)) problems.push(`${at}: needs a "why": one or two sentences the reveal shows.`)
  })
}

/** One question file, as read from disk: its path from the project folder and its parsed contents. */
export interface BankFile {
  path: string
  data: unknown
}

/** The category a question file is for, from its name: data/questions/email.json → email. */
export function categoryOfFile(path: string): string | null {
  const name = /([^/\\]+)\.json$/.exec(path)?.[1] ?? null
  return name && (CATEGORY_IDS as readonly string[]).includes(name) ? name : null
}

/** Every problem in the whole bank: each question, plus ids used twice and files in the wrong place. */
export function validateBank(files: readonly BankFile[]): string[] {
  const problems: string[] = []
  const seen = new Map<string, string>()
  for (const file of files) {
    const category = categoryOfFile(file.path)
    if (!category) problems.push(`${file.path}: question files are named after a category: ${CATEGORY_IDS.map((c) => `${c}.json`).join(', ')}.`)
    if (!Array.isArray(file.data)) {
      problems.push(`${file.path}: should be a list of questions, written [ … ] (an empty list [] is fine).`)
      continue
    }
    const generated = /[/\\]generated[/\\]/.test(file.path)
    for (const q of file.data) {
      problems.push(...validateQuestion(q, file.path, category))
      if (!isRecord(q) || !isText(q.id)) continue
      const earlier = seen.get(q.id)
      if (earlier) problems.push(`${file.path} ${q.id}: the id "${q.id}" is already used in ${earlier}. Every question needs its own id.`)
      // (Only in the bank: a saved game's story parts do have such ids.)
      if (PART_ID.test(q.id)) problems.push(`${file.path} ${q.id}: an id can't end in "-p" and a number: the game names a story's later parts that way.`)
      else seen.set(q.id, file.path)
      if (generated && q.reviewed === undefined) problems.push(`${file.path} ${q.id}: a generated question needs "reviewed": false until someone has checked it.`)
    }
  }
  return problems
}
