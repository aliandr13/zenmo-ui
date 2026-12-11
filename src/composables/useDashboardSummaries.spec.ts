import { describe, expect, it } from 'vitest'
import { formatUtilizationLines } from './useDashboardSummaries'

describe('formatUtilizationLines (ZEN-079)', () => {
  it('colors each currency line by its utilization', () => {
    const lines = formatUtilizationLines(
      new Map([
        ['USD', 25],
        ['EUR', 10],
        ['CAD', 12.5],
      ]),
    )
    expect(lines).toEqual([
      { text: '12.5% (CAD)', cls: 'text-warning fw-semibold' },
      { text: '10% (EUR)', cls: '' },
      { text: '25% (USD)', cls: 'text-danger fw-semibold' },
    ])
  })
})
