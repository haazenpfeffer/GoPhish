import { Coffee } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect } from 'react'
import { markReminderShown, SUPPORT_ADDRESS, SUPPORT_URL, SUPPORT_WORDS } from '../../utils/support.ts'
import { Button } from '../ui/Button.tsx'
import { Modal } from '../ui/Modal.tsx'

/**
 * The donation reminder on the host screen, for repeat visitors (see
 * src/utils/support.ts). It comes up once the awards are done, never during a
 * game and never over the lobby's join QR code. A projector is a poor place to
 * pay from, so it carries a QR code for someone's phone as well as the link.
 */
export function SupportDialog({ onClose }: { onClose: () => void }) {
  // Counted as shown as soon as it's on screen.
  useEffect(markReminderShown, [])
  return (
    <Modal
      title={SUPPORT_WORDS.title}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          {/* No button takes the focus: it opens by itself, and a ring on "Maybe later" would point at it. The dialog has it, so Esc and Tab work. */}
          <Button onClick={onClose}>
            Maybe later
          </Button>
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-strong px-4 font-semibold whitespace-nowrap text-on-strong transition-colors hover:bg-strong-hover"
          >
            <Coffee className="h-[1.1em] w-[1.1em]" aria-hidden="true" /> Donate on Ko-fi
          </a>
        </>
      }
    >
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        <div className="w-36 shrink-0 rounded-2xl bg-white p-2.5">
          <QRCodeSVG
            value={SUPPORT_URL}
            size={240}
            level="M"
            marginSize={0}
            title={`QR code that opens the Gone Phishin’ Ko-fi page, ${SUPPORT_ADDRESS}`}
            style={{ display: 'block', width: '100%', height: 'auto' }}
          />
        </div>
        <div className="min-w-0 text-center sm:text-left">
          <p className="text-lg">{SUPPORT_WORDS.body}</p>
          <p className="mt-3 text-sm text-dim">
            {/* Kept on one line: split at its hyphen it would read as "ko-" and "fi.com". */}
            Scan the code with your phone, or go to <span className="font-mono whitespace-nowrap text-ink">{SUPPORT_ADDRESS}</span>.
          </p>
        </div>
      </div>
    </Modal>
  )
}
