import { CornerDownRight, FileText, Paperclip, TriangleAlert } from 'lucide-react'
import { type EmailContent, refang } from '../../questions/schema.ts'
import { Mark } from './Callouts.tsx'
import { SenderPicture } from './CompanyLogo.tsx'
import { UrlText } from '../ui/UrlText.tsx'

/**
 * An email, drawn as a plain, generic mail client (no real product's look,
 * no real logos; only the host's own company logo, when they gave one, as
 * the picture beside a sender that is or passes for their company): the subject, the sender's name with their address beside
 * it in a lighter color, Reply-To only when it differs from From, the
 * "outside your organization" banner when flagged, the body, its buttons and
 * links, attachment chips, an optional QR code and a quoted earlier message.
 *
 * Nothing here is a real link. Buttons and links are drawn as text, with
 * where they really go always written underneath (a projector has no hover)
 * and also in a tooltip for the instructor's mouse.
 *
 * Every size is in em, so the screen around it decides how big it is drawn.
 */
export function EmailMockup({ email }: { email: EmailContent }) {
  const showReplyTo = email.replyTo && email.replyTo.trim().toLowerCase() !== email.fromAddress.trim().toLowerCase()

  return (
    <article aria-label={`Email from ${email.fromName}: ${email.subject}`} className="mail rounded-[0.6em] shadow-xl">
      {email.external && (
        <Mark anchor="banner" className="mail-banner flex items-center gap-[0.5em] rounded-t-[0.6em] px-[1.1em] py-[0.45em] text-[0.875em] font-semibold">
          <TriangleAlert className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
          This message came from outside your organization.
        </Mark>
      )}

      <div className="px-[1.1em] pt-[0.8em] pb-[0.9em]">
        <Mark anchor="subject" as="p" className="text-[1.2em] leading-tight font-bold">
          {email.subject}
        </Mark>

        <div className="mt-[0.6em] flex items-start gap-[0.6em]">
          <SenderPicture sender={{ name: email.fromName, address: email.fromAddress }} className="h-[2.2em] w-[2.2em] text-[1em]" />
          <div className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
            {/* The time sits beside the sender when there's room, and drops below it on a narrow phone. */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-[0.8em]">
              <Mark anchor="from" as="p" className="min-w-0 flex-1 basis-[12em]">
                <span className="font-bold">{email.fromName}</span> <span className="mail-muted text-[0.875em]">&lt;{email.fromAddress}&gt;</span>
              </Mark>
              {email.sent && (
                <Mark anchor="sent" as="p" className="mail-muted shrink-0 text-[0.875em]">
                  {email.sent}
                </Mark>
              )}
            </div>
            {/* A little air above, so a ring around the sender line doesn't sit on this line. */}
            {email.to && <p className="mail-muted mt-[0.3em] text-[0.875em]">To: {email.to}</p>}
            {showReplyTo && (
              <Mark anchor="replyTo" as="p" className="mail-muted mt-[0.3em] text-[0.875em]">
                Reply-To: {email.replyTo}
              </Mark>
            )}
          </div>
        </div>
      </div>

      <div className="mail-body flex flex-col gap-[0.6em] border-t px-[1.1em] pt-[0.8em] pb-[1em] leading-snug">
        {email.body.map((paragraph, i) => (
          <Mark key={i} anchor={`body:${i + 1}`} as="p" className="whitespace-pre-line">
            {paragraph}
          </Mark>
        ))}

        {email.links?.map((link, i) => {
          const where = refang(link.href)
          return (
            <Mark key={i} anchor={`link:${i + 1}`} className="flex flex-col items-start gap-[0.2em]">
              {link.style === 'link' ? (
                <span title={where} className="mail-link underline">
                  {link.text}
                </span>
              ) : (
                <span title={where} className="mail-button rounded-[0.35em] px-[1em] py-[0.35em] font-semibold">
                  {link.text}
                </span>
              )}
              <span className="mail-muted flex items-center gap-[0.3em] text-[0.875em]">
                <CornerDownRight className="h-[1em] w-[1em] shrink-0" aria-hidden="true" />
                <span>
                  Goes to{' '}
                  <span className="font-mono [overflow-wrap:anywhere]">
                    <UrlText text={where} />
                  </span>
                </span>
              </span>
            </Mark>
          )
        })}

        {email.qr && (
          <Mark anchor="qr" className="flex items-center gap-[0.8em]">
            <FakeQr />
            {email.qr.caption && <p className="mail-muted text-[0.875em]">{email.qr.caption}</p>}
          </Mark>
        )}

        {email.attachments && email.attachments.length > 0 && (
          <ul aria-label="Attachments" className="flex flex-wrap gap-[0.5em]">
            {email.attachments.map((file, i) => (
              <Mark key={i} anchor={`attachment:${i + 1}`} as="li" className="mail-chip flex items-center gap-[0.4em] rounded-[0.4em] border px-[0.6em] py-[0.3em]">
                <FileText className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
                <span className="font-semibold">{file.name}</span>
                {file.size && <span className="mail-muted text-[0.875em]">{file.size}</span>}
                <Paperclip className="mail-muted h-[0.9em] w-[0.9em]" aria-hidden="true" />
              </Mark>
            ))}
          </ul>
        )}

        {email.quote && (
          <Mark anchor="quote" className="mail-quote border-l-[0.2em] pl-[0.8em] text-[0.875em]">
            <p className="mail-muted">
              On {email.quote.sent ?? 'an earlier day'}, {email.quote.from} wrote:
            </p>
            <p className="whitespace-pre-line">{email.quote.text}</p>
          </Mark>
        )}
      </div>
    </article>
  )
}

/**
 * A QR code that can't be scanned: three corner squares and a made-up
 * pattern, drawn so the room can see "there's a QR code here" without any
 * phone in the room being able to open it.
 */
function FakeQr() {
  const size = 21
  const cells: [number, number][] = []
  // A fixed pattern (the same every time), away from the corners.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const corner = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12)
      if (!corner && (x * 7 + y * 13 + x * y) % 5 < 2) cells.push([x, y])
    }
  }
  const finder = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y} width={7} height={7} fill="#111" />
      <rect x={x + 1} y={y + 1} width={5} height={5} fill="#fff" />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill="#111" />
    </g>
  )
  return (
    <svg role="img" aria-label="A QR code (a picture only: it can't be scanned)" viewBox="-1 -1 23 23" className="h-[5.5em] w-[5.5em] shrink-0 rounded-[0.2em] bg-white">
      {cells.map(([x, y]) => (
        <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill="#111" />
      ))}
      {finder(0, 0)}
      {finder(14, 0)}
      {finder(0, 14)}
    </svg>
  )
}
