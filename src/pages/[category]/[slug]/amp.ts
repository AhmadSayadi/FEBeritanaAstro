import type { APIRoute } from 'astro'
import { fetchArticleFull } from '@/lib/data'
import { sanitizeContent } from '@/lib/sanitize'
import { toAmpContent, escHtml, escAttr } from '@/lib/amp'
import { buildArticleSeo } from '@/lib/seo'
import {
  buildNewsArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildWebsiteSchema,
  buildOrganizationSchema,
} from '@/lib/schema'
import { getSiteConfig } from '@/lib/site-config'
import { getImageUrl, getImageSrcSet } from '@/lib/api'
import { formatBylineDateTimeID } from '@/lib/date'
import { articleUpdatedLabelAt } from '@/lib/articleDates'
import { getContentTypeMeta, cleanKeyPoints, isSponsored, markSponsoredLinks } from '@/lib/contentType'
import { ENABLE_AMP, ARTICLE_TTL, SITE_URL_RAW, GA_ID, ADSENSE_ID, ENABLE_SOURCE_ATTRIBUTION } from '@/lib/env'

export const prerender = false

/**
 * AMP version of an article: /{category}/{slug}/amp.
 *
 * On/off via ENABLE_AMP in .env (runtime; `pm2 restart` to apply).
 *  - OFF: 308 to the canonical /{category}/{slug} (the legacy behaviour, which
 *    keeps link equity of old AMP URLs).
 *  - ON:  a standalone AMP document. It can't reuse Layout.astro because AMP
 *    forbids the site's own JS (React islands, gtag, adsbygoogle). Ads come
 *    from <amp-auto-ads> (AdSense Auto ads, publisher ID only) and analytics
 *    from <amp-analytics type="gtag">.
 *
 * The canonical page advertises this URL via <link rel="amphtml"> (seo.ts), and
 * this page points back with <link rel="canonical">.
 */

const AMP_BOILERPLATE =
  '<style amp-boilerplate>body{-webkit-animation:-amp-start 8s steps(1,end) 0s 1 normal both;-moz-animation:-amp-start 8s steps(1,end) 0s 1 normal both;-ms-animation:-amp-start 8s steps(1,end) 0s 1 normal both;animation:-amp-start 8s steps(1,end) 0s 1 normal both}@-webkit-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@-moz-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@-ms-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@-o-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}</style><noscript><style amp-boilerplate>body{-webkit-animation:none;-moz-animation:none;-ms-animation:none;animation:none}</style></noscript>'

// Kept small: AMP caps <style amp-custom> at 75 KB and forbids !important.
const AMP_CSS = `
:root{--p:#E53935;--t:#111827;--m:#6b7280;--b:#e5e7eb}
*{box-sizing:border-box}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--t);background:#fff;line-height:1.6}
a{color:var(--p);text-decoration:none}
.wrap{max-width:760px;margin:0 auto;padding:0 16px}
.top{border-bottom:1px solid var(--b);background:#fff}
.top .wrap{display:flex;align-items:center;justify-content:space-between;height:56px}
.brand{font-size:26px;font-weight:800;color:var(--p);letter-spacing:-.5px}
.top .cat{font-size:13px;font-weight:700;text-transform:uppercase;color:var(--t)}
.crumb{font-size:12px;color:var(--m);margin:16px 0 8px}
.crumb a{color:var(--m)}
h1{font-size:26px;line-height:1.25;margin:0 0 12px}
.by{font-size:13px;color:var(--m);margin-bottom:16px}
.by a{font-weight:700}
.by span{display:block}
.by .badge{display:inline-block;margin-top:4px;padding:1px 8px;border-radius:4px;background:#f3f4f6;color:#374151;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.03em}
.src{margin:-6px 0 16px;padding-left:10px;border-left:2px solid var(--b);font-size:12px;color:var(--m)}
.kp{margin:0 0 20px;padding:14px 18px;border-left:4px solid var(--p);background:#f9fafb;border-radius:8px}
.kp h2{margin:0 0 6px;font-size:13px;letter-spacing:.05em;text-transform:uppercase;color:var(--p)}
.kp ul{margin:0;padding-left:1.2em;font-size:15px}
.kp li{margin:4px 0}
.hero{margin:0 0 20px}
.hero figcaption{font-size:12px;color:var(--m);margin-top:6px}
.body{font-size:17px}
.body p{margin:0 0 1em}
.body h2,.body h3,.body h4{line-height:1.3;margin:1.4em 0 .6em}
.body blockquote{margin:1em 0;padding:.2em 1em;border-left:4px solid var(--p);color:#374151}
.body figure{margin:1.2em 0}
.body figcaption{font-size:13px;color:var(--m)}
.body table{width:100%;border-collapse:collapse;font-size:15px;display:block;overflow-x:auto}
.body th,.body td{border:1px solid var(--b);padding:6px 8px;text-align:left}
.body ul,.body ol{padding-left:1.3em}
.body pre{white-space:pre-wrap;background:#f9fafb;padding:12px;font-size:14px}
.tags{margin:24px 0;display:flex;flex-wrap:wrap;gap:8px}
.tags a{font-size:13px;padding:4px 10px;border:1px solid var(--b);border-radius:999px;color:var(--t)}
.rel{margin:28px 0;border-top:1px solid var(--b);padding-top:16px}
.rel h2{font-size:18px;margin:0 0 8px}
.rel ul{list-style:none;padding:0;margin:0}
.rel li{padding:10px 0;border-bottom:1px solid var(--b)}
.rel a{color:var(--t);font-weight:600}
.full{display:block;text-align:center;margin:24px 0;padding:12px;border:1px solid var(--p);border-radius:8px;font-weight:700}
footer{border-top:1px solid var(--b);margin-top:24px;padding:20px 0;font-size:12px;color:var(--m);text-align:center}
`.replace(/\n/g, '')

const ext = (name: string, version = '0.1') =>
  `<script async custom-element="${name}" src="https://cdn.ampproject.org/v0/${name}-${version}.js"></script>`

/** JSON for <script type="application/ld+json"|"application/json">, safe in HTML. */
const jsonForHtml = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')

const redirect = (location: string) =>
  new Response(null, {
    status: 308,
    headers: { Location: location, 'Cache-Control': 'public, max-age=3600, s-maxage=3600' },
  })

export const GET: APIRoute = async ({ params }) => {
  const canonicalPath = `/${params.category}/${params.slug}`
  if (!ENABLE_AMP) return redirect(canonicalPath)

  const data = await fetchArticleFull(params.slug!)
  if (!data?.article) {
    return new Response('Not Found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'private, no-store' },
    })
  }

  const { article } = data
  const categorySlug = article.category?.slug || 'berita'
  const seo = buildArticleSeo(article)

  // No AMP for noindex articles or external canonicals (seo.ts omits amphtml
  // for those too) — send readers to the normal page.
  if (!seo.ampHref) return redirect(`/${categorySlug}/${article.slug}`)
  // One AMP URL per article: fix a wrong category segment.
  if (params.category !== categorySlug) return redirect(seo.ampHref)

  const siteUrl = (SITE_URL_RAW || 'https://beritana.com').replace(/\/$/, '')
  const config = await getSiteConfig()
  const siteName = config.site_name || 'Beritana'
  const canonicalHref = new URL(seo.canonical || `/${categorySlug}/${article.slug}`, siteUrl).href.replace(/\/$/, '')
  const articleUrl = `/${categorySlug}/${article.slug}`

  const safeHtml = sanitizeContent(article.content)
  const content = toAmpContent(isSponsored(article.content_type) ? markSponsoredLinks(safeHtml) : safeHtml)
  // Exactly one <h1> per page (the headline): demote any <h1> in the body.
  content.html = content.html.replace(/<(\/?)h1\b/gi, '<$1h2')

  const adsenseId = (config.adsense_id || ADSENSE_ID || '').trim()
  const gaId = (config.ga_id || GA_ID || '').trim()
  const withAds = /^ca-pub-\d+$/.test(adsenseId)
  const withGa = /^(G|UA)-[A-Z0-9-]+$/i.test(gaId)

  // JSON-LD: the SAME set as the canonical page (Google requires structured
  // data parity between AMP and canonical). WebSite + Organization are needed
  // because NewsArticle references #website and #organization by @id.
  const schemas: object[] = []
  const addSchema = (label: string, build: () => object | null) => {
    try {
      const s = build()
      if (s) schemas.push(s)
    } catch (e) {
      console.error(`[amp] JSON-LD ${label} failed:`, e)
    }
  }
  addSchema('website', () => buildWebsiteSchema())
  addSchema('organization', () => buildOrganizationSchema())
  addSchema('article', () => buildNewsArticleSchema(article))
  addSchema('breadcrumb', () =>
    buildBreadcrumbSchema([
      { name: 'Beranda', url: siteUrl },
      { name: article.category?.name || 'Berita', url: `${siteUrl}/${categorySlug}` },
      { name: article.title, url: canonicalHref },
    ])
  )
  addSchema('faq', () => (article.faqs && article.faqs.length > 0 ? buildFaqSchema(article.faqs) : null))

  // Page-level SEO meta that the canonical page also emits.
  const authorName = article.author?.name || ''
  const keywords = seo.keywords || ''

  // Open Graph / Twitter card — the same values the canonical page emits, so a
  // shared /amp link (WhatsApp, Facebook, X, Telegram) shows title + image.
  // og:url points at the canonical URL so share counts consolidate there.
  const ogImage = seo.image?.url ? new URL(seo.image.url, siteUrl).href : ''
  const ogTitle = seo.title || article.title
  const ogTags = [
    ['property', 'og:type', 'article'],
    ['property', 'og:url', canonicalHref],
    ['property', 'og:site_name', siteName],
    ['property', 'og:locale', 'id_ID'],
    ['property', 'og:title', ogTitle],
    ['property', 'og:description', seo.description || ''],
    ['property', 'og:image', ogImage],
    ['property', 'og:image:width', ogImage && seo.image?.width ? String(seo.image.width) : ''],
    ['property', 'og:image:height', ogImage && seo.image?.height ? String(seo.image.height) : ''],
    ['property', 'og:image:alt', ogImage ? seo.image?.alt || '' : ''],
    ['property', 'article:published_time', seo.article?.publishedTime || ''],
    ['property', 'article:modified_time', seo.article?.modifiedTime || ''],
    ['property', 'article:section', seo.article?.section || ''],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:site', '@beritanacom'],
    ['name', 'twitter:title', ogTitle],
    ['name', 'twitter:description', seo.description || ''],
    ['name', 'twitter:image', ogImage],
    ['name', 'twitter:image:alt', ogImage ? seo.image?.alt || '' : ''],
  ]
    .filter(([, , v]) => v)
    .map(([k, n, v]) => `<meta ${k}="${n}" content="${escAttr(v)}">`)
    .concat((seo.article?.tags || []).map((t) => `<meta property="article:tag" content="${escAttr(t)}">`))
    .join('\n')

  const hero = getImageUrl(article.thumbnail_url, { width: 1200 })
  const heroSrcset = getImageSrcSet(article.thumbnail_url)
  const heroOk = /^https?:\/\//i.test(hero)
  const credit = article.thumbnail_credit || ''
  const updatedAt = articleUpdatedLabelAt(article)
  const typeBadge = getContentTypeMeta(article.content_type)
  const keyPoints = cleanKeyPoints(article.key_points)

  const extensions = [
    ...(withAds ? ['amp-auto-ads'] : []),
    ...(withGa ? ['amp-analytics'] : []),
    ...content.extensions,
  ]

  const byline = [
    article.author
      ? `<a href="/profile/${escAttr(article.author.slug)}" rel="author">${escHtml(article.author.name)}</a>`
      : '',
    `<span><time datetime="${escAttr(article.published_at)}">Terbit ${escHtml(formatBylineDateTimeID(article.published_at))} WIB</time></span>`,
    updatedAt
      ? `<span><time datetime="${escAttr(updatedAt)}">Diperbarui ${escHtml(formatBylineDateTimeID(updatedAt))} WIB</time></span>`
      : '',
    typeBadge ? `<span class="badge">${escHtml(typeBadge.label)}</span>` : '',
  ].join('')

  // "Dilansir dari …" — same toggle and rule as the canonical ArticleHeader.
  const sourceUrl = /^https?:\/\//i.test(article.source_url || '') ? (article.source_url as string) : ''
  const sourceName = article.source_name || ''
  const attributionHtml =
    ENABLE_SOURCE_ATTRIBUTION && (sourceUrl || sourceName)
      ? `<p class="src">Dilansir dari ${
          sourceUrl
            ? `<a href="${escAttr(sourceUrl)}" target="_blank" rel="noopener noreferrer nofollow">${escHtml(sourceName || sourceUrl)}</a>`
            : escHtml(sourceName)
        }</p>`
      : ''

  const keyPointsHtml = keyPoints.length
    ? `<aside class="kp article-key-points" aria-labelledby="ringkasnya-title"><h2 id="ringkasnya-title">Ringkasnya</h2><ul>${keyPoints
        .map((p) => `<li>${escHtml(p)}</li>`)
        .join('')}</ul></aside>`
    : ''

  const tags = (article.tags || [])
    .filter((t) => t?.slug && t?.name)
    .map((t) => `<a href="/tag/${escAttr(t.slug)}">${escHtml(t.name)}</a>`)
    .join('')

  const related = (data.related || [])
    .filter((r) => r?.slug && r?.title)
    .slice(0, 5)
    .map((r) => `<li><a href="/${escAttr(r.category?.slug || 'berita')}/${escAttr(r.slug)}">${escHtml(r.title)}</a></li>`)
    .join('')

  const html = `<!doctype html>
<html amp lang="id">
<head>
<meta charset="utf-8">
<script async src="https://cdn.ampproject.org/v0.js"></script>
${extensions.map((e) => ext(e)).join('\n')}
<title>${escHtml(`${seo.title || article.title} | ${siteName}`)}</title>
<link rel="canonical" href="${escAttr(canonicalHref)}">
<meta name="viewport" content="width=device-width,initial-scale=1">
${seo.description ? `<meta name="description" content="${escAttr(seo.description)}">` : ''}
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
${keywords ? `<meta name="keywords" content="${escAttr(keywords)}">` : ''}
${authorName ? `<meta name="author" content="${escAttr(authorName)}">` : ''}
<meta name="theme-color" content="#E53935">
<link rel="icon" href="/images/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="96x96" href="/images/favicon-96x96.png">
<link rel="apple-touch-icon" href="/images/apple-touch-icon.png">
${ogTags}
${AMP_BOILERPLATE}
<style amp-custom>${AMP_CSS}</style>
${schemas.map((s) => `<script type="application/ld+json">${jsonForHtml(s)}</script>`).join('\n')}
</head>
<body>
${withAds ? `<amp-auto-ads type="adsense" data-ad-client="${escAttr(adsenseId)}"></amp-auto-ads>` : ''}
${
  withGa
    ? `<amp-analytics type="gtag" data-credentials="include"><script type="application/json">${jsonForHtml({
        vars: { gtag_id: gaId, config: { [gaId]: { groups: 'default' } } },
      })}</script></amp-analytics>`
    : ''
}
<header class="top"><div class="wrap">
<a class="brand" href="/">${escHtml(siteName)}</a>
<a class="cat" href="/${escAttr(categorySlug)}">${escHtml(article.category?.name || 'Berita')}</a>
</div></header>
<main class="wrap">
<nav class="crumb"><a href="/">Beranda</a> › <a href="/${escAttr(categorySlug)}">${escHtml(article.category?.name || 'Berita')}</a></nav>
<article>
<h1>${escHtml(article.title)}</h1>
<div class="by">${byline}</div>
${attributionHtml}
${
  heroOk
    ? `<figure class="hero"><amp-img src="${escAttr(hero)}"${heroSrcset ? ` srcset="${escAttr(heroSrcset)}" sizes="(max-width: 760px) 100vw, 760px"` : ''} width="1200" height="675" layout="responsive" alt="${escAttr(article.thumbnail_alt || article.title)}"></amp-img>${credit ? `<figcaption>${escHtml(credit)}</figcaption>` : ''}</figure>`
    : ''
}
${keyPointsHtml}
<div class="body">${content.html}</div>
${tags ? `<div class="tags">${tags}</div>` : ''}
</article>
<a class="full" href="${escAttr(articleUrl)}">Baca versi lengkap</a>
${related ? `<section class="rel"><h2>Baca Juga</h2><ul>${related}</ul></section>` : ''}
</main>
<footer><div class="wrap">© ${new Date().getFullYear()} ${escHtml(siteName)}</div></footer>
</body>
</html>`

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': `public, max-age=0, s-maxage=${ARTICLE_TTL}, stale-while-revalidate=86400`,
      // Own CSP: the site CSP (middleware) only allows same-origin scripts,
      // which would block the AMP runtime. Ads/analytics run in AMP-managed
      // cross-origin iframes, so script-src only needs the AMP CDN.
      'Content-Security-Policy': "script-src 'self' https://cdn.ampproject.org/ blob:; object-src 'none'; base-uri 'self'",
    },
  })
}
