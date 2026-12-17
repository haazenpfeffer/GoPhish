/**
 * The 24 fish players pick from (data/avatars.json). Every fish has its own
 * name and its own shape, so players are never told apart by color alone.
 * Data-free (no questions), so the phone uses it too.
 */
import list from '../../data/avatars.json'

export type FishBody = 'oval' | 'round' | 'long' | 'slim' | 'disc' | 'flat' | 'eel' | 'box'
export type FishTail = 'fork' | 'fan' | 'round' | 'veil' | 'none'
export type FishFin = 'soft' | 'spiky' | 'sail' | 'veil' | 'tall' | 'fringe'
export type FishPattern = 'plain' | 'spots' | 'dots' | 'stripe' | 'bands' | 'belly' | 'patches' | 'waves'
export type FishExtra = 'none' | 'lure' | 'whiskers' | 'sword' | 'spikes'

export interface Fish {
  id: string
  name: string
  body: FishBody
  tail: FishTail
  fin: FishFin
  pattern: FishPattern
  extra: FishExtra
  /** The body color and a second color for fins and markings (hex). */
  color: string
  accent: string
}

export const FISH: readonly Fish[] = list as Fish[]

const BY_ID = new Map(FISH.map((fish) => [fish.id, fish]))

export function isFishId(value: unknown): value is string {
  return typeof value === 'string' && BY_ID.has(value)
}

/** A fish by id; an unknown id (from an older save) gets the first fish rather than nothing. */
export function fishById(id: string): Fish {
  return BY_ID.get(id) ?? FISH[0]!
}

/** The first fish nobody has taken yet (or the first fish, in the unlikely case all are taken). */
export function firstFreeFish(taken: readonly string[]): string {
  return (FISH.find((fish) => !taken.includes(fish.id)) ?? FISH[0]!).id
}
