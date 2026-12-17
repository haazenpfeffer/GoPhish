/**
 * The awards' names and descriptions, from data/awards.json (checked by
 * `npm run validate`, which the build runs first). The host screen passes
 * this to the game when the ceremony starts.
 */
import book from '../../data/awards.json'
import type { AwardBook } from './awards.ts'

export const AWARD_BOOK = book as unknown as AwardBook
