const MIN_LENGTH = 8
/** The most bcrypt takes, in UTF-8: 72 Latin letters, 36 Cyrillic ones. */
const MAX_BYTES = 72

/** Why the API would reject this new password (its `@ValidPassword`), or an empty string. */
export function newPasswordError(password: string): string {
  if (password.length < MIN_LENGTH) return `Password must be at least ${MIN_LENGTH} characters`
  if (!password.trim()) return "Password can't be only spaces"
  if (new TextEncoder().encode(password).length > MAX_BYTES) {
    return `Password is too long: use at most ${MAX_BYTES} Latin letters and digits, or about half as many in other alphabets`
  }
  return ''
}
