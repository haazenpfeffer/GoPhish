import { AArrowDown, AArrowUp, ChevronLeft } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { PhoneQuestion } from '../../net/protocol.ts'
import { QuestionView } from '../mockups/QuestionView.tsx'
import { Modal } from '../ui/Modal.tsx'

/** Text sizes the reader can step through (1 = the phone's normal size). */
const SIZES = [0.875, 1, 1.15, 1.3, 1.5] as const
const SIZE_KEY = 'gone-phishin:look-closer-size'

function savedSize(): number {
  try {
    // Nothing saved yet means the normal size (Number(null) would be 0, the smallest).
    const saved = localStorage.getItem(SIZE_KEY)
    const i = saved === null ? 1 : Number(saved)
    return Number.isInteger(i) && i >= 0 && i < SIZES.length ? i : 1
  } catch {
    return 1
  }
}

/**
 * "Look closer": the question as the big screen shows it (the email, the
 * headers, the pop-up, the story, the options), drawn on the phone for anyone
 * sitting far from the screen or who wants to read it up close. It shows only
 * what the big screen already shows: nothing about the answer.
 *
 * The text can be made bigger or smaller (remembered on this phone), and the
 * countdown stays in view, so nobody forgets the clock while reading.
 */
export function LookCloser(props: { question: PhoneQuestion; countdown: ReactNode; onClose: () => void }) {
  const [size, setSize] = useState(savedSize)
  const resize = (step: number) => {
    const next = Math.min(SIZES.length - 1, Math.max(0, size + step))
    setSize(next)
    try {
      localStorage.setItem(SIZE_KEY, String(next))
    } catch {
      // Private browsing may not keep it; the size still changes for now.
    }
  }
  const { question } = props

  return (
    <Modal
      title="Look closer"
      onClose={props.onClose}
      width="max-w-3xl h-full"
      footer={
        <div className="flex w-full items-center gap-2">
          {props.countdown}
          <div className="ml-auto flex gap-1" role="group" aria-label="Text size">
            <button
              type="button"
              onClick={() => resize(-1)}
              disabled={size === 0}
              aria-label="Smaller text"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-raised disabled:opacity-40"
            >
              <AArrowDown className="h-6 w-6" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => resize(1)}
              disabled={size === SIZES.length - 1}
              aria-label="Larger text"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-raised disabled:opacity-40"
            >
              <AArrowUp className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          <button type="button" onClick={props.onClose} className="flex h-11 items-center gap-1 rounded-xl bg-strong pr-4 pl-2 font-bold text-on-strong">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            Back
          </button>
        </div>
      }
    >
      <div style={{ fontSize: `${SIZES[size]}em` }}>
        <p className="mb-3 text-[1.15em] leading-snug font-bold">{question.prompt}</p>
        <QuestionView type={question.type} content={question.content} prompt={question.prompt} options={question.options} part={question.part} />
      </div>
    </Modal>
  )
}
