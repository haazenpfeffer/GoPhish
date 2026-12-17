import { describe, expect, it } from 'vitest'
import { afterReminder, afterVisit, isReminderVisit, NO_VISITS, readVisitLog, type VisitLog } from './support.ts'

const visits = (count: number, from: VisitLog = NO_VISITS) => Array.from({ length: count }).reduce<VisitLog>((log) => afterVisit(log), from)

describe('the donation reminder', () => {
  it('leaves a first visit alone and comes up for repeat visitors', () => {
    expect(visits(1).due).toBe(false)
    expect(visits(2)).toEqual({ loads: 2, due: true })
  })

  it('then comes back every fifth visit', () => {
    const reminded = [...Array(20).keys()].map((i) => i + 1).filter(isReminderVisit)
    expect(reminded).toEqual([2, 7, 12, 17])

    let log = afterReminder(visits(2))
    for (let n = 3; n <= 6; n++) {
      log = afterVisit(log)
      expect(log.due).toBe(false)
    }
    expect(afterVisit(log)).toEqual({ loads: 7, due: true })
  })

  it('stays due until it has actually been shown', () => {
    // The second visit never reached a quiet moment, so nothing was shown; two visits later it is still waiting.
    const waiting = visits(2, visits(2))
    expect(waiting).toEqual({ loads: 4, due: true })
    expect(afterReminder(waiting)).toEqual({ loads: 4, due: false })
    // And the next one still comes on the seventh visit, not five after the late showing.
    expect(visits(3, afterReminder(waiting)).due).toBe(true)
  })

  it('treats anything odd in storage as a first visit', () => {
    for (const bad of [null, undefined, 'five', 5, {}, { loads: -1 }, { loads: 2.5 }, { loads: '5', due: true }]) {
      expect(readVisitLog(bad)).toEqual(NO_VISITS)
    }
    expect(readVisitLog({ loads: 4, due: 'yes' })).toEqual({ loads: 4, due: false })
    expect(readVisitLog({ loads: 9, due: true })).toEqual({ loads: 9, due: true })
  })
})
