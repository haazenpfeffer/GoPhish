import { Building2 } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { type Company, cleanName, nameFromDomain, normalizeDomain } from '../../questions/company.ts'
import { HOUSE, isOwnCompany, lookalikeSamples } from '../../questions/rebrand.ts'
import { Button } from '../ui/Button.tsx'
import { Modal } from '../ui/Modal.tsx'

/**
 * The lobby's Company setting: the host's own email domain (and the company's
 * name), so every question is set there instead of at the made-up Bluegrass
 * Freight. Shows what it will look like before it's used: the address and a
 * few of the lookalikes the questions will make from it.
 */
export function CompanyDialog(props: { company: Company | null; onSave: (company: Company | null) => void; onClose: () => void }) {
  const own = isOwnCompany(props.company) ? props.company : null
  const [domainText, setDomainText] = useState(own?.domain ?? '')
  const [nameText, setNameText] = useState(own?.name ?? '')
  const formId = useId()
  const hintId = useId()

  const domain = normalizeDomain(domainText)
  const typed = domainText.trim().length > 0
  // Left empty, the name comes from the domain.
  const name = cleanName(nameText) ?? (domain ? nameFromDomain(domain) : null)
  const company = domain && name ? { domain, name } : null

  const save = (e?: FormEvent) => {
    e?.preventDefault()
    if (!company) return
    props.onSave(company)
    props.onClose()
  }

  return (
    <Modal
      title="Your company"
      onClose={props.onClose}
      width="max-w-3xl"
      footer={
        <>
          {own && (
            <Button
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                props.onSave(null)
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
        <p>
          Set every question at your own company instead of the made-up {HOUSE.name}: its name, its addresses, and lookalikes of them in
          the phishing.
        </p>
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-[3fr_2fr]">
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
            <p className="mt-1">They only ever show as text, never as links. Saved on this computer, from the next game.</p>
          </div>
        )}
      </form>
    </Modal>
  )
}
