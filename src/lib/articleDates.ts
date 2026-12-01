/**
 * Article date helpers — one rule for the "Diperbarui" label, JSON-LD
 * dateModified, og:article:modified_time and sitemap <lastmod>.
 *
 * Use `modified_at` (set by the backend ONLY when an editor changes the title or
 * body of a published article; equals published_at if never edited). Do NOT
 * use `updated_at`: it used to move on every view/share/like, which made old
 * articles look freshly edited. The backend keeps sending it for compatibility.
 */

/** Edits closer than this to publish time are treated as "not updated". */
export const UPDATED_LABEL_THRESHOLD_MS = 5 * 60 * 1000

type Dated = { modified_at?: string | null; published_at?: string | null }

/** Parse to epoch ms, or NaN for missing/invalid values. */
function ms(value?: string | null): number {
  return value ? new Date(value).getTime() : NaN
}

/** Raw last-edit timestamp: modified_at, else published_at. */
export function articleModifiedAt(a: Dated): string | undefined {
  if (!Number.isNaN(ms(a.modified_at))) return a.modified_at as string
  if (!Number.isNaN(ms(a.published_at))) return a.published_at as string
  return undefined
}

/** ISO string for <lastmod>/JSON-LD, or undefined when no valid date exists. */
export function articleModifiedIso(a: Dated): string | undefined {
  const raw = articleModifiedAt(a)
  return raw ? new Date(raw).toISOString() : undefined
}

/**
 * Timestamp to show as "Diperbarui", or null when the article was not
 * meaningfully edited after publishing.
 */
export function articleUpdatedLabelAt(a: Dated): string | null {
  const published = ms(a.published_at)
  const modified = ms(a.modified_at)
  if (Number.isNaN(published) || Number.isNaN(modified)) return null
  return modified - published > UPDATED_LABEL_THRESHOLD_MS ? (a.modified_at as string) : null
}
