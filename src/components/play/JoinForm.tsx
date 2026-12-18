import { useState } from 'react'
import { CODE_LENGTH, CODE_LETTERS } from '../../net/roomApi.ts'
import { FISH, isFishId } from '../../utils/avatars.ts'
import { cleanText, hasVisibleText, MAX_NAME_LENGTH } from '../../utils/names.ts'
import { isBlockedName } from '../../utils/profanity.ts'
import type { PhoneIdentity } from '../../utils/storage.ts'
import { Button } from '../ui/Button.tsx'
import { CodeTiles } from '../ui/CodeTiles.tsx'
import { Logo } from '../ui/Logo.tsx'
import { SupportLink } from '../ui/SupportLink.tsx'
import { FishPicker } from './FishPicker.tsx'

/** A typed room code, tidied: capitals, only the letters codes use, at most four. */
export function tidyCode(text: string): string {
  return text
    .toUpperCase()
    .split('')
    .filter((c) => CODE_LETTERS.includes(c))
    .join('')
    .slice(0, CODE_LENGTH)
}

/** A fish to start on for someone who hasn't picked one before: a random one, so a room isn't all guppies. */
function randomFish(): string {
  return FISH[Math.floor(Math.random() * FISH.length)]!.id
}

/**
 * The phone's first screen: room code (filled in from the QR code's link),
 * name and fish. `problem` is why the last try was turned away (a name already
 * taken, say), with a free name to offer instead.
 */
export function JoinForm(props: {
  code: string | null
  saved: Partial<PhoneIdentity>
  problem?: string | null
  suggest?: string | null
  /** A word from the host screen above the form (the room was cleared for a new game). */
  notice?: string | null
  onJoin: (code: string, name: string, fish: string) => void
}) {
  const [code, setCode] = useState(props.code ?? '')
  const [editingCode, setEditingCode] = useState(!props.code)
  const [name, setName] = useState(props.saved.name ?? '')
  const [fish, setFish] = useState(() => (isFishId(props.saved.fish) ? props.saved.fish : randomFish()))
  const cleanName = cleanText(name, MAX_NAME_LENGTH) ?? ''
  // Checked here as you type (and again by the host screen, which has the final say).
  const blocked = cleanName !== '' && isBlockedName(cleanName)
  const ready = code.length === CODE_LENGTH && hasVisibleText(cleanName) && !blocked
  const nameProblem = blocked ? 'That name isn’t allowed. Pick another one.' : props.problem

  return (
    <form
      className="flex flex-1 flex-col gap-5 py-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) props.onJoin(code, cleanName, fish)
      }}
    >
      <Logo className="mt-2 text-2xl" />
      <div>
        <h1 tabIndex={-1} className="text-3xl font-extrabold tracking-tight outline-none">
          Join the game
        </h1>
        <p className="mt-1 text-dim">Your phone is your answer pad. Keep your answers to yourself!</p>
      </div>
      {props.notice && (
        <p role="status" className="rounded-xl border border-strong/60 bg-panel px-4 py-3 font-semibold">
          {props.notice}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <label htmlFor="join-code" className="font-semibold">
          Room code
        </label>
        {editingCode ? (
          <input
            id="join-code"
            value={code}
            onChange={(e) => setCode(tidyCode(e.target.value))}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputMode="text"
            placeholder="ABCD"
            className="h-14 rounded-xl border border-line bg-panel px-4 font-mono text-2xl font-bold tracking-[0.4em] uppercase placeholder:text-faint"
            aria-describedby="join-code-hint"
          />
        ) : (
          <div className="flex items-center gap-3">
            <CodeTiles code={code} className="text-5xl" />
            <button type="button" className="min-h-12 px-3 text-sm text-dim underline" onClick={() => setEditingCode(true)}>
              Change
            </button>
          </div>
        )}
        {editingCode && (
          <p id="join-code-hint" className="text-sm text-dim">
            The four letters on the big screen.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="join-name" className="font-semibold">
          Your name
        </label>
        <input
          id="join-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="nickname"
          autoFocus={!editingCode && !name}
          placeholder="Up to 16 letters"
          aria-invalid={Boolean(nameProblem)}
          aria-describedby={nameProblem ? 'join-name-problem' : undefined}
          className={`h-14 rounded-xl border bg-panel px-4 text-xl placeholder:text-faint ${nameProblem ? 'border-warn' : 'border-line'}`}
        />
        {nameProblem && (
          <p id="join-name-problem" role="alert" className="text-sm text-warn">
            {nameProblem}
          </p>
        )}
        {props.suggest && !blocked && (
          <Button size="md" className="self-start" onClick={() => setName(props.suggest!)}>
            Use “{props.suggest}”
          </Button>
        )}
      </div>

      <FishPicker value={fish} onChange={setFish} />
      <SupportLink className="-mt-2 self-center py-1 text-sm" />

      {/* The Join button stays in reach at the bottom while the fish list scrolls. */}
      <div className="sticky bottom-0 -mx-4 mt-auto bg-gradient-to-t from-matte via-matte/95 to-transparent px-4 pt-4 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!ready}>
          Join the game
        </Button>
      </div>
    </form>
  )
}
