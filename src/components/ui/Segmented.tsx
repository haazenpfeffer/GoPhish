/**
 * A row of buttons where exactly one is chosen, used for on/off switches and
 * small sets of choices. Each choice is a real button, so it works with a TV
 * remote's arrows and select button (a dropdown would not).
 */
export function Segmented<T extends string | number>(props: {
  value: T
  onChange: (value: T) => void
  options: readonly (readonly [T, string])[]
  disabled?: boolean
  /** What the choice is about, for screen readers. */
  label?: string
  /** Sized for the host screen's settings panel, which scales like a slide. */
  compact?: boolean
}) {
  return (
    <div
      role="group"
      aria-label={props.label}
      className={`inline-flex shrink-0 border border-line bg-matte ${props.compact ? 'rounded-[0.5rem] p-[0.15rem]' : 'rounded-xl p-1'} ${props.disabled ? 'opacity-45' : ''}`}
    >
      {props.options.map(([value, label]) => (
        <button
          key={String(value)}
          type="button"
          disabled={props.disabled}
          aria-pressed={props.value === value}
          onClick={() => props.onChange(value)}
          // The choices sit edge to edge and the chosen one is bright, so a focus ring
          // drawn around a choice would melt into its bright neighbour. The ring goes
          // inside the button instead (the "!" lets it beat the page-wide ring style),
          // dark on the chosen one. In Windows contrast themes, where colors are
          // replaced, the chosen one uses the system's "selected" colors.
          className={`font-semibold transition-colors focus:-outline-offset-4! ${
            props.compact ? 'min-h-[1.6rem] min-w-[1.9rem] rounded-[0.38rem] px-[0.5rem] py-[0.18rem] text-[0.72rem]' : 'rounded-lg px-3 py-1.5 text-sm'
          } ${
            props.value === value
              ? 'bg-strong text-on-strong focus:outline-on-strong! forced-colors:bg-[color:Highlight] forced-colors:text-[color:HighlightText] forced-colors:forced-color-adjust-none'
              : 'text-dim hover:text-ink'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
