/**
 * Vorbis Comment keys that carry a chapter field (case-insensitive).
 *
 * Group 1 is the chapter number (1 to 3 digits, so `CHAPTER1` and `CHAPTER001`
 * name the same chapter); group 2 is the optional `NAME` / `URL` suffix.
 * Anything else — `CHAPTERS`, `CHAPTER001FOO`, a 4-digit number — is an
 * ordinary entry.
 *
 * Deliberately not global / sticky: a stateless pattern is safe to share.
 */
export const CHAPTER_KEY_PATTERN = /^CHAPTER(\d{1,3})(NAME|URL)?$/i;
