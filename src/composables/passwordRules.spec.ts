import { describe, expect, it } from 'vitest'
import { newPasswordError } from './passwordRules'

describe('newPasswordError (#65)', () => {
  it.each(['a'.repeat(8), 'a'.repeat(72), 'ж'.repeat(36)])('accepts %s', (password) => {
    expect(newPasswordError(password)).toBe('')
  })

  it.each([
    ['a'.repeat(7), 'at least 8 characters'],
    [' '.repeat(8), 'only spaces'],
    ['a'.repeat(73), 'too long'],
    ['ж'.repeat(37), 'too long'],
  ])('rejects "%s": %s', (password, reason) => {
    expect(newPasswordError(password)).toContain(reason)
  })
})
