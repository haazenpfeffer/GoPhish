/** A score, written for people: 1,250, with a real minus sign below zero (−750). */
export function formatPoints(n: number): string {
  return (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US')
}

/** A change in score: +1,250, or −750 for a loss. */
export function formatChange(n: number): string {
  return (n < 0 ? '−' : '+') + Math.abs(n).toLocaleString('en-US')
}
