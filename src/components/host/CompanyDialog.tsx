import { Building2, ImagePlus, Trash2 } from 'lucide-react'
import { type ChangeEvent, type FormEvent, useId, useRef, useState } from 'react'
import { type Company, cleanName, nameFromDomain, normalizeDomain } from '../../questions/company.ts'
import { HOUSE, isOwnCompany, lookalikeSamples } from '../../questions/rebrand.ts'
import { LogoError, logoFromFile } from '../../utils/logo.ts'
import { Button } from '../ui/Button.tsx'
import { Modal } from '../ui/Modal.tsx'

/**
 * The lobby's Company setting: the host's own email domain (and the company's
 * name), so every question is set there instead of at the made-up Bluegrass
 * Freight, and if they like, the company's logo, shown as the sender's
 * picture wherever the company sends something or is pretended to. Shows what
 * it will look like before it's used: the address and a few of the lookalikes
 * the questions will make from it.
 */
export function CompanyDialog(props: {
  company: Company | null
  logo: string | null
  onSave: (company: Company | null, logo: string | null) => void
  onClose: () => void
}) {
  const own = isOwnCompany(props.company) ? props.company : null
  const [domainText, setDomainText] = useState(own?.domain ?? '')
  const [nameText, setNameText] = useState(own?.name ?? '')
  const [logo, setLogo] = useState(own ? props.logo : null)
  const [logoNote, setLogoNote] = useState<string | null>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const formId = useId()
  const hintId = useId()
  const logoHintId = useId()

  const chooseLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Cleared, so picking the same file again (after removing it) still counts as a change.
    e.target.value = ''
    if (!file) return
    try {
      setLogo(await logoFromFile(file))
      setLogoNote(null)
    } catch (error) {
      setLogoNote(error instanceof LogoError ? error.message : 'Couldn’t use that picture. Try a PNG or JPG.')
    }
  }

  const domain = normalizeDomain(domainText)
  const typed = domainText.trim().length > 0
  // Left empty, the name comes from the domain.
  const name = cleanName(nameText) ?? (domain ? nameFromDomain(domain) : null)
  const company = domain && name ? { domain, name } : null

  const save = (e?: FormEvent) => {
    e?.preventDefault()
    if (!company) return
    props.onSave(company, logo)
    props.onClose()
  }

  return (
    <Modal
      title="Your company"
      onClose={props.onClose}
      width="max-w-4xl"
      footer={
        <>
          {own && (
            <Button
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                props.onSave(null, null)
                props.onClose()
              }}
            >
              Back to {HOUSE.name}
            </Button>
          )}
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={formId} disabled={!company}>
            <Building2 className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
            Use {company ? company.name : 'it'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={save} className="flex flex-col gap-4">
        <p>Set every question at your own company instead of the made-up {HOUSE.name}.</p>
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-[3fr_2fr_auto]">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${formId}-domain`} className="font-semibold">
              Email domain
            </label>
            <input
              id={`${formId}-domain`}
              data-autofocus=""
              value={domainText}
              onChange={(e) => setDomainText(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="url"
              placeholder="yourcompany.com"
              aria-describedby={hintId}
              aria-invalid={typed && !domain}
              className="h-12 rounded-xl border border-line bg-panel px-4 font-mono text-lg placeholder:text-faint"
            />
            <p id={hintId} className={`text-sm ${typed && !domain ? 'text-warn' : 'text-dim'}`}>
              {!typed
                ? 'The part after the @ in your work email address.'
                : !domain
                  ? 'That doesn’t look like a domain. Try the part after the @ in your work email address.'
                  : `Using ${domain}.`}
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${formId}-name`} className="font-semibold">
              Company name
            </label>
            <input
              id={`${formId}-name`}
              value={nameText}
              onChange={(e) => setNameText(e.target.value)}
              autoComplete="organization"
              maxLength={40}
              placeholder={domain ? nameFromDomain(domain) : 'Your Company'}
              className="h-12 rounded-xl border border-line bg-panel px-4 text-lg placeholder:text-faint"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="font-semibold">Logo</span>
            <div className="flex h-12 items-center gap-2">
              {logo && (
                <img src={logo} alt="Your logo" className="h-12 w-12 shrink-0 rounded-xl border border-line bg-white object-contain p-1" />
              )}
              <input
                ref={filePicker}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/bmp"
                aria-label="Logo picture"
                aria-describedby={logoHintId}
                className="sr-only"
                tabIndex={-1}
                onChange={chooseLogo}
              />
              {logo ? (
                <Button className="h-12" onClick={() => setLogo(null)}>
                  <Trash2 className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
                  Remove logo
                </Button>
              ) : (
                <Button className="h-12" aria-describedby={logoHintId} onClick={() => filePicker.current?.click()}>
                  <ImagePlus className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
                  Add a logo
                </Button>
              )}
            </div>
            <p id={logoHintId} role={logoNote ? 'alert' : undefined} className={`max-w-[14rem] text-sm ${logoNote ? 'text-warn' : 'text-dim'}`}>
              {logoNote ?? (logo ? 'Shown on this computer only.' : 'Optional: PNG, JPG or SVG.')}
            </p>
          </div>
        </div>
        {company && (
          <div className="rounded-xl border border-line bg-panel px-4 py-2.5 text-sm text-dim">
            <p>
              <span className="font-semibold text-ink">In the questions:</span> your address,{' '}
              <span className="font-mono text-ink">you@{company.domain}</span>, and lookalikes to spot, such as{' '}
              {lookalikeSamples(company).map((sample, i) => (
                <span key={sample}>
                  {i > 0 && ' · '}
                  {/* Each address kept whole: split at its hyphen it would read as two. */}
                  <span className="font-mono whitespace-nowrap text-ink">{sample}</span>
                </span>
              ))}
            </p>
            <p className="mt-1">
              They only ever show as text, never as links.{' '}
              {logo && 'The logo shows beside senders that are, or pretend to be, your company: use one you’re allowed to use. '}
              Saved on this computer, from the next game.
            </p>
          </div>
        )}
      </form>
    </Modal>
  )
}
