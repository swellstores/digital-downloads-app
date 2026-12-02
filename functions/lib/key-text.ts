// Import-free, so the admin pages can count repeats in a pasted list the same way the server stores keys.

/**
 * The form a key is looked up by: no spaces and upper case, so a buyer who
 * retypes a key in lower case or with stray spaces still matches it.
 */
export function normalizeKey(key: string): string {
  return key.replace(/\s+/g, "").toUpperCase();
}
