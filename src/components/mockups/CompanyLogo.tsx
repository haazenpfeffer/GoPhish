import { createContext, useContext } from 'react'
import { type Company, speaksForCompany } from '../../questions/company.ts'

/**
 * The host's own company and its logo, while the host has given one (see
 * src/utils/logo.ts). Only the host screen provides it: phones never get the
 * logo, so their Look closer shows each sender's initial.
 */
export const CompanyLogoContext = createContext<{ company: Company; logo: string } | null>(null)

/** Who sent something, as the mock-ups know them. */
interface Sender {
  name: string
  /** An email address or a web address. */
  address?: string
  /** The organization a chat request names. */
  org?: string
}

/** The logo, when this sender is the company or passes for it (a logo proves nothing: phishing copies it too). */
function useLogoFor(sender: Sender): string | null {
  const brand = useContext(CompanyLogoContext)
  return brand && speaksForCompany(brand.company, sender) ? brand.logo : null
}

/** A sender's round picture: the company's logo for the company and its lookalikes, otherwise their initial. */
export function SenderPicture({ sender, className = '' }: { sender: Sender; className?: string }) {
  const logo = useLogoFor(sender)
  return (
    <div aria-hidden="true" className={`mail-avatar flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold ${logo ? 'border border-[#dfe4ea] bg-white!' : ''} ${className}`}>
      {logo ? <img src={logo} alt="" data-company-logo="" className="h-full w-full object-contain p-[14%]" /> : sender.name.trim().charAt(0).toUpperCase() || '?'}
    </div>
  )
}

/** The company's logo at the top of a page of its own, such as a sign-in page: only when the page is the company's or passes for it. */
export function PageLogo({ title, address }: { title: string; address: string }) {
  const logo = useLogoFor({ name: title, address })
  if (!logo) return null
  return <img src={logo} alt="" data-company-logo="" className="mb-[0.3em] block h-[1.7em] max-w-[70%] object-contain object-left" />
}
