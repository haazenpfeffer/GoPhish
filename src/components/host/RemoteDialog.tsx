import { CircleCheck, Smartphone, Unplug } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Button } from '../ui/Button.tsx'
import { Modal } from '../ui/Modal.tsx'

/**
 * The Host remote window: a QR code for the instructor's own phone, which then
 * runs the game from anywhere in the room (src/net/remote.ts).
 *
 * The code inside it works only while this window is open, and the window
 * closes by itself once a phone pairs, so the code is on the big screen for a
 * few seconds at most. Pairing another phone signs the old remote out.
 */
export function RemoteDialog(props: {
  /** What the QR code opens (null until the room is open). */
  url: string | null
  /** The host page is open at an address only this computer can reach. */
  isLoopback: boolean
  /** A remote is paired, and whether it is connected right now. */
  paired: boolean
  connected: boolean
  onUnpair: () => void
  onClose: () => void
}) {
  return (
    <Modal
      title="Host remote"
      width="max-w-xl"
      onClose={props.onClose}
      footer={
        <>
          {props.paired && (
            <Button onClick={props.onUnpair}>
              <Unplug className="h-4 w-4" aria-hidden="true" />
              Disconnect the remote
            </Button>
          )}
          <Button variant="primary" onClick={props.onClose} data-autofocus="">
            Done
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-5">
        {/* data-address: for the browser check, which can't read a QR code (it's never shown or read aloud). */}
        <div className="shrink-0 rounded-2xl bg-white p-3 shadow-lg" data-address={props.url ?? undefined}>
          {props.url ? (
            <QRCodeSVG value={props.url} title="Host remote QR code" className="block h-44 w-44" marginSize={0} />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center text-center text-sm text-matte">Opening a room…</div>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3 text-base leading-snug">
          <p className="flex items-center gap-2 font-bold">
            <Smartphone className="h-5 w-5 shrink-0 text-strong" aria-hidden="true" />
            Run the game from your own phone
          </p>
          <p className="text-dim">
            Scan this with your phone’s camera. It becomes a remote: next, pause, skip, discussion points, sound and ending the game, with the answer and the
            discussion points in your hand.
          </p>
          <p className="text-dim">
            <span className="font-semibold text-ink">Only you should scan it.</span> The code works only while this window is open, and the window closes by
            itself once your phone connects.
          </p>
          {props.isLoopback && (
            <p className="text-sm text-warn">Phones can’t open this computer’s “localhost” address. Open the host page at the computer’s network address first.</p>
          )}
          {props.paired && (
            <p role="status" className="flex items-center gap-2 text-sm font-semibold">
              <CircleCheck className={`h-4 w-4 shrink-0 ${props.connected ? 'text-legit' : 'text-dim'}`} aria-hidden="true" />
              {props.connected ? 'A remote is connected. Scanning again moves it to another phone.' : 'A remote is paired but not connected right now.'}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
