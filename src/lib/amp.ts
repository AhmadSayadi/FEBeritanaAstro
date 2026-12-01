/**
 * Convert article HTML into AMP-valid HTML for /{category}/{slug}/amp.
 *
 * Input MUST already be the output of sanitizeContent() (XSS-safe). This is a
 * second, stricter allowlist pass that only keeps what AMP accepts:
 *  - <img>    -> <amp-img layout="responsive">
 *  - <iframe> -> amp-youtube / amp-vimeo / amp-instagram / amp-twitter /
 *                amp-facebook when the src is a known embed, else amp-iframe
 *  - <video>/<audio> -> amp-video / amp-audio
 *  - social <blockquote> embeds (X/Twitter, Instagram, TikTok) -> amp-* tags
 *  - drops <script>, <style>, inline style/class/id and anything else AMP
 *    rejects (unknown embeds degrade to their plain text + link).
 *
 * Returns the HTML plus the AMP extensions it uses, so the page can load the
 * matching <script custom-element> tags (AMP requires exactly those).
 */
import sanitizeHtml from 'sanitize-html'

/** AMP extensions this converter can emit (amp-img is built into v0.js). */
export const AMP_EXTENSIONS = [
  'amp-video',
  'amp-audio',
  'amp-iframe',
  'amp-youtube',
  'amp-vimeo',
  'amp-twitter',
  'amp-instagram',
  'amp-tiktok',
  'amp-facebook',
] as const

const DEFAULT_IMG_W = 1200
const DEFAULT_IMG_H = 675

/** Positive integer from an attribute like "640" or "640px", else null. */
function dim(value?: string): number | null {
  if (!value) return null
  const m = /^(\d{1,5})(?:px)?$/.exec(value.trim())
  const n = m ? parseInt(m[1], 10) : NaN
  return n > 0 ? n : null
}

function isHttps(url?: string): url is string {
  return !!url && /^https:\/\//i.test(url)
}

function escAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/* ─── Social blockquote embeds (need the inner HTML, so regex pre-pass) ─── */

const BLOCKQUOTE_RE = /<blockquote\b([^>]*)>([\s\S]*?)<\/blockquote>/gi

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(attrs)
  return m ? m[1] : undefined
}

function convertEmbedBlockquotes(html: string): string {
  return html.replace(BLOCKQUOTE_RE, (whole, attrs: string, inner: string) => {
    const cls = attr(attrs, 'class') || ''
    const all = attrs + inner

    if (/\btwitter-tweet\b/.test(cls)) {
      const id = attr(attrs, 'data-tweet-id') || /(?:twitter|x)\.com\/[^/"'\s]+\/status(?:es)?\/(\d+)/i.exec(all)?.[1]
      if (id && /^\d+$/.test(id)) {
        return `<amp-twitter data-tweetid="${id}" width="375" height="472" layout="responsive"></amp-twitter>`
      }
    }

    if (/\binstagram-media\b/.test(cls)) {
      const code = /instagram\.com\/(?:[^/"'\s]+\/)?(?:p|reel|tv)\/([A-Za-z0-9_-]+)/i.exec(
        attr(attrs, 'data-instgrm-permalink') || all
      )?.[1]
      if (code) {
        return `<amp-instagram data-shortcode="${code}" data-captioned width="400" height="400" layout="responsive"></amp-instagram>`
      }
    }

    if (/\btiktok-embed\b/.test(cls)) {
      const id = attr(attrs, 'data-video-id') || /tiktok\.com\/@[^/"'\s]+\/video\/(\d+)/i.exec(all)?.[1]
      if (id && /^\d+$/.test(id)) {
        return `<amp-tiktok data-src="${id}" width="325" height="575"></amp-tiktok>`
      }
    }

    // Not a known embed (or no id found): leave it; the sanitize pass below
    // keeps it as a plain quote (class/data-* stripped).
    return whole
  })
}

/* ─── <iframe> -> AMP component ─── */

function convertIframe(attribs: sanitizeHtml.Attributes): sanitizeHtml.Tag {
  const src = attribs.src || ''
  const w = dim(attribs.width) || 16
  const h = dim(attribs.height) || 9
  const box = { width: String(w), height: String(h), layout: 'responsive' }

  let m = /(?:youtube(?:-nocookie)?\.com\/(?:embed|shorts)\/|youtu\.be\/)([\w-]{11})/i.exec(src)
  if (m) return { tagName: 'amp-youtube', attribs: { 'data-videoid': m[1], width: '480', height: '270', layout: 'responsive' } }

  m = /player\.vimeo\.com\/video\/(\d+)/i.exec(src)
  if (m) return { tagName: 'amp-vimeo', attribs: { 'data-videoid': m[1], width: '500', height: '281', layout: 'responsive' } }

  m = /instagram\.com\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/i.exec(src)
  if (m) return { tagName: 'amp-instagram', attribs: { 'data-shortcode': m[1], 'data-captioned': '', width: '400', height: '400', layout: 'responsive' } }

  m = /platform\.twitter\.com\/embed\/Tweet\.html\?[^"]*\bid=(\d+)/i.exec(src)
  if (m) return { tagName: 'amp-twitter', attribs: { 'data-tweetid': m[1], width: '375', height: '472', layout: 'responsive' } }

  m = /facebook\.com\/plugins\/(post|video)\.php\?[^"]*\bhref=([^&"]+)/i.exec(src)
  if (m) {
    let href = ''
    try { href = decodeURIComponent(m[2]) } catch { href = '' }
    if (isHttps(href)) {
      return {
        tagName: 'amp-facebook',
        attribs: { 'data-href': href, ...(m[1] === 'video' ? { 'data-embed-as': 'video' } : {}), width: '552', height: '310', layout: 'responsive' },
      }
    }
  }

  // Any other https embed (maps, datawrapper, threads, ...) -> amp-iframe.
  if (isHttps(src)) {
    return {
      tagName: 'amp-iframe',
      attribs: {
        src,
        ...box,
        sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
        frameborder: '0',
        ...(attribs.title ? { title: attribs.title } : {}),
      },
    }
  }

  // Non-https / empty src: AMP can't embed it — drop (see exclusiveFilter).
  return { tagName: 'amp-drop', attribs: {} }
}

const AMP_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'blockquote', 'pre', 'code', 'span', 'div', 'section', 'article',
    'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'mark', 'small', 'br', 'hr',
    'a', 'abbr', 'cite', 'q', 'time',
    'figure', 'figcaption',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
    'amp-img', ...AMP_EXTENSIONS,
  ],
  allowedAttributes: {
    a: ['href', 'title', 'rel', 'target'],
    blockquote: ['cite'],
    ol: ['start'],
    time: ['datetime'],
    th: ['colspan', 'rowspan', 'scope'],
    td: ['colspan', 'rowspan'],
    'amp-img': ['src', 'srcset', 'sizes', 'alt', 'title', 'width', 'height', 'layout'],
    'amp-video': ['src', 'poster', 'width', 'height', 'layout', 'controls', 'loop'],
    'amp-audio': ['src', 'controls', 'loop'],
    'amp-iframe': ['src', 'width', 'height', 'layout', 'sandbox', 'frameborder', 'title'],
    'amp-youtube': ['data-videoid', 'width', 'height', 'layout'],
    'amp-vimeo': ['data-videoid', 'width', 'height', 'layout'],
    'amp-twitter': ['data-tweetid', 'width', 'height', 'layout'],
    'amp-instagram': ['data-shortcode', 'data-captioned', 'width', 'height', 'layout'],
    'amp-tiktok': ['data-src', 'width', 'height'],
    'amp-facebook': ['data-href', 'data-embed-as', 'width', 'height', 'layout'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { 'amp-img': ['https', 'http'] },
  allowProtocolRelative: false,
  transformTags: {
    img: (_tag, attribs) => {
      const src = attribs.src || ''
      if (!/^https?:\/\//i.test(src)) return { tagName: 'amp-drop', attribs: {} }
      const w = dim(attribs.width)
      const h = dim(attribs.height)
      const [width, height] = w && h ? [w, h] : [DEFAULT_IMG_W, DEFAULT_IMG_H]
      return {
        tagName: 'amp-img',
        attribs: {
          src,
          ...(attribs.srcset ? { srcset: attribs.srcset } : {}),
          ...(attribs.sizes ? { sizes: attribs.sizes } : {}),
          alt: attribs.alt || '',
          width: String(width),
          height: String(height),
          layout: 'responsive',
        },
      }
    },
    iframe: (_tag, attribs) => convertIframe(attribs),
    video: (_tag, attribs) => {
      if (!isHttps(attribs.src)) return { tagName: 'amp-drop', attribs: {} }
      return {
        tagName: 'amp-video',
        attribs: {
          src: attribs.src,
          ...(isHttps(attribs.poster) ? { poster: attribs.poster } : {}),
          width: String(dim(attribs.width) || 640),
          height: String(dim(attribs.height) || 360),
          layout: 'responsive',
          controls: '',
        },
      }
    },
    audio: (_tag, attribs): sanitizeHtml.Tag =>
      isHttps(attribs.src)
        ? { tagName: 'amp-audio', attribs: { src: attribs.src, controls: '' } }
        : { tagName: 'amp-drop', attribs: {} },
    a: (tagName, attribs) => {
      const out: sanitizeHtml.Attributes = { ...attribs }
      // AMP allows only these target values.
      if (out.target && !['_blank', '_self', '_top'].includes(out.target)) delete out.target
      if (out.target === '_blank') {
        out.rel = Array.from(new Set(['noopener', 'noreferrer', ...(out.rel || '').split(/\s+/).filter(Boolean)])).join(' ')
      }
      return { tagName, attribs: out }
    },
  },
  // Remove elements that became unembeddable, and media wrappers AMP rejects.
  exclusiveFilter: (frame) =>
    frame.tag === 'amp-drop' ||
    (frame.tag === 'amp-img' && !frame.attribs.src),
  // Drop the body of tags AMP forbids instead of leaking their text.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'amp-drop'],
}

export interface AmpContent {
  html: string
  /** AMP extension names used in `html` (need <script custom-element>). */
  extensions: string[]
}

/** Convert sanitized article HTML to AMP. */
export function toAmpContent(sanitizedHtml: string | null | undefined): AmpContent {
  if (!sanitizedHtml) return { html: '', extensions: [] }
  const html = sanitizeHtml(convertEmbedBlockquotes(sanitizedHtml), AMP_OPTIONS)
  const extensions = AMP_EXTENSIONS.filter((name) => html.includes(`<${name}`))
  return { html, extensions }
}

/** Escape text for HTML element content. */
export function escHtml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export { escAttr }
