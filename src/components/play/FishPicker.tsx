import { Ban } from 'lucide-react'
import { FISH, fishById } from '../../utils/avatars.ts'
import { FishAvatar } from '../ui/FishAvatar.tsx'

/**
 * The 24 fish to choose from, six across. Each is a real radio button at
 * least 48 pixels square, named for screen readers. A fish someone else in
 * the room already has is marked "taken" with an icon as well as fading, so
 * the difference never rests on color alone.
 */
export function FishPicker(props: { value: string; onChange: (fish: string) => void; taken?: ReadonlySet<string> }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 font-semibold">
        Your fish: <span className="text-strong">{fishById(props.value).name}</span>
      </legend>
      <div role="radiogroup" aria-label="Your fish" className="grid grid-cols-6 gap-1.5">
        {FISH.map((fish) => {
          const chosen = props.value === fish.id
          const taken = !chosen && (props.taken?.has(fish.id) ?? false)
          return (
            <button
              key={fish.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={taken ? `${fish.name} (taken)` : fish.name}
              disabled={taken}
              onClick={() => props.onChange(fish.id)}
              className={`relative flex aspect-square min-h-12 min-w-12 items-center justify-center rounded-xl border-2 p-0.5 transition-colors ${
                chosen ? 'border-strong bg-raised' : taken ? 'border-transparent bg-matte' : 'border-line bg-panel hover:border-edge'
              }`}
            >
              <FishAvatar fish={fish.id} dim={taken} className="h-full w-full" />
              {taken && <Ban className="absolute right-0.5 bottom-0.5 h-4 w-4 text-dim" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
