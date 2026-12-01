/**
 * Merged / retired category slugs -> the slug (or section path) that replaced
 * them. Used for permanent (301) redirects so old category URLs keep their
 * links and search signals after the newsroom merges categories in the CMS.
 *
 * Article URLs need no entry here: /{category}/{slug} already 301s to the
 * article's current category (see src/pages/[category]/[slug].astro), so once
 * the backend moves an article, its old URL redirects automatically.
 *
 * To retire another category: add `old: 'new'` here, deploy, then let the
 * backend move its articles and delete it. Values are a category slug or an
 * absolute site path (e.g. '/video' for a non-category section).
 */
export const CATEGORY_REDIRECTS: Readonly<Record<string, string>> = {
  // Duplicates (December 2026 cleanup). Kept the slug with the most articles.
  films: 'film',
  'k-pop': 'kpop',
  'gaya-hidup': 'lifestyle',
  // Empty category that duplicates the /video section.
  videos: '/video',
}

/** Target path for a retired category slug, or null if the slug is current. */
export function categoryRedirectPath(slug: string | undefined): string | null {
  if (!slug) return null
  const to = CATEGORY_REDIRECTS[slug.toLowerCase()]
  if (!to) return null
  return to.startsWith('/') ? to : `/${to}`
}
