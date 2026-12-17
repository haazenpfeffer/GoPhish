import { FishingHook, ShieldCheck } from 'lucide-react'
import type { ComponentType, SVGProps } from 'react'

/**
 * How "Phishing" and "Legit" look everywhere: coral with a fishing hook, and
 * seafoam with a shield. Never told apart by color alone: each always comes
 * with its icon and its word.
 */
export const VERDICT_LOOK: Record<string, { label: string; Icon: ComponentType<SVGProps<SVGSVGElement>>; fill: string; text: string }> = {
  phishing: { label: 'Phishing', Icon: FishingHook, fill: 'bg-phish text-on-phish', text: 'text-phish' },
  legit: { label: 'Legit', Icon: ShieldCheck, fill: 'bg-legit text-on-legit', text: 'text-legit' },
}
