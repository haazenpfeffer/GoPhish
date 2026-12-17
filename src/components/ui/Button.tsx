import type { ButtonHTMLAttributes, Ref } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost'
type Size = 'sm' | 'md' | 'lg' | 'xl' | 'slide'

const VARIANTS: Record<Variant, string> = {
  // A waiting main button still says something worth reading ("Waiting for 3 more
  // players"), so when it is switched off its words stay clear in every theme: dim
  // text on the raised grey, with an outline so it still looks like a button.
  primary:
    'border border-transparent bg-strong text-on-strong hover:bg-strong-hover disabled:border-line disabled:bg-raised disabled:text-dim',
  secondary:
    'bg-raised text-ink border border-line hover:border-edge hover:bg-hover disabled:opacity-45 disabled:hover:border-line',
  ghost: 'text-dim hover:text-ink hover:bg-raised disabled:opacity-45',
}

const SIZES: Record<Size, string> = {
  sm: 'h-9 px-3 text-sm gap-1.5 rounded-lg',
  md: 'h-11 px-4 text-base gap-2 rounded-xl',
  lg: 'h-14 px-6 text-xl gap-2.5 rounded-2xl',
  // The host screen's big main buttons (it scales like a slide, so rem sizes read from the back of the room).
  xl: 'h-[2.6rem] px-[1.4rem] text-[1.2rem] gap-[0.5rem] rounded-[0.8rem]',
  // The host screen's small controls (Pause, Skip), also sized like a slide.
  slide: 'h-[1.75rem] px-[0.75rem] text-[0.7rem] gap-[0.35rem] rounded-[0.5rem]',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  /** The button itself, for moving the highlight to it (React passes it on like any other prop). */
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    />
  )
}
