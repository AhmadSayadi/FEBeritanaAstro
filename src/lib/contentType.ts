/**
 * Everything that depends on an article's content_type, in one place:
 * the byline badge, the schema.org @type, and sponsored-link handling.
 * Dipakai oleh ArticleHeader (byline), AuthorProfilePage, schema.ts, dan AMP.
 */
import type { Article } from '@/lib/types'

export type ContentType = NonNullable<Article['content_type']>

export interface ContentTypeMeta {
  label: string
  className: string
}

export const CONTENT_TYPE_META: Record<ContentType, ContentTypeMeta> = {
  berita:      { label: 'Berita',      className: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300' },
  adaptasi:    { label: 'Adaptasi',    className: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300' },
  penjelas:    { label: 'Penjelas',    className: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300' },
  analisis:    { label: 'Analisis',    className: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300' },
  opini:       { label: 'Opini',       className: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  advertorial: { label: 'Advertorial', className: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
  kreatif:     { label: 'Kreatif',     className: 'bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-300' },
}

/**
 * Badge meta for the byline, or null when no badge should show.
 * `berita` is the default type (almost every article), so it gets no badge —
 * a badge is only useful when it tells the reader something different.
 */
export function getContentTypeMeta(type: Article['content_type']): ContentTypeMeta | null {
  if (!type || type === 'berita') return null
  return CONTENT_TYPE_META[type] ?? null
}

/**
 * schema.org type for the article JSON-LD. All are NewsArticle subtypes, so
 * Google still treats them as news, but can tell opinion, analysis,
 * background and sponsored content apart from straight reporting.
 */
const SCHEMA_TYPE: Partial<Record<ContentType, string>> = {
  opini: 'OpinionNewsArticle',
  analisis: 'AnalysisNewsArticle',
  penjelas: 'BackgroundNewsArticle',
  advertorial: 'AdvertiserContentArticle',
}

export function schemaTypeFor(type: Article['content_type']): string {
  return (type && SCHEMA_TYPE[type]) || 'NewsArticle'
}

/** Paid/sponsored content — outbound links must carry rel="sponsored". */
export function isSponsored(type: Article['content_type']): boolean {
  return type === 'advertorial'
}

/**
 * Add rel="sponsored" to every outbound link (anything not on beritana.com) in
 * already-sanitized HTML. Internal links are left as they are.
 */
export function markSponsoredLinks(html: string): string {
  return html.replace(/<a\b([^>]*)>/gi, (tag, attrs: string) => {
    const href = /\bhref\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] || ''
    let external = false
    try {
      const u = new URL(href, 'https://beritana.com')
      external = /^https?:$/.test(u.protocol) && u.hostname.replace(/^www\./, '') !== 'beritana.com'
    } catch {
      external = false
    }
    if (!external) return tag
    const relMatch = /\brel\s*=\s*"([^"]*)"/i.exec(attrs)
    const rel = new Set((relMatch?.[1] || '').split(/\s+/).filter(Boolean))
    rel.add('sponsored')
    const relAttr = `rel="${[...rel].join(' ')}"`
    return relMatch ? tag.replace(relMatch[0], relAttr) : tag.replace(/<a\b/i, `<a ${relAttr}`)
  })
}

/**
 * Clean "Ringkasnya" bullets from the backend: trim, drop empties and
 * duplicates, cap at 4. Returns [] when there is nothing to show.
 */
export function cleanKeyPoints(points: Article['key_points']): string[] {
  if (!Array.isArray(points)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of points) {
    if (typeof p !== 'string') continue
    const t = p.replace(/\s+/g, ' ').trim()
    if (!t || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    out.push(t)
    if (out.length === 4) break
  }
  return out
}
