import { socialImage } from '@/config/social-image';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { LOCALIZED_PATHS, localeUrl, OG_LOCALE, SITE_URL } from '@/config/site';
import { getLanguage, LANGUAGES, LOCALE_PREFIXES, type Language } from '@/lib/language';
import { documentTitle } from '@/lib/seo-title';

// The domain, the og:locale map, the URL shape and the set of fully-translated routes all come from
// the site manifest, which scripts/seo-prerender.ts reads too — so the <head> this component sets at
// runtime and the one baked into the prerendered HTML are derived from the same table and cannot
// disagree. Everything outside LOCALIZED_PATHS (the English-only /doc reference, /design, …)
// canonicalizes to its English root URL, so a localized chrome wrapper around English content is
// never indexed as a separate, near-duplicate page.

type SeoProps = {
  /** Page title; rendered as "<title> — LeClap". Omit on the home page for the default. */
  title?: string;
  description?: string;
  /** Logical route path (leading slash, no locale prefix) used for the canonical + alternates. */
  path?: string;
  /** Keep this route out of the index (private/utility pages). */
  noindex?: boolean;
  /** The localized alt of a route's own preview image (social-image.ts); the shared card keeps its own. */
  imageAlt?: string;
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  const selector = `meta[${attr}="${key}"]`;
  let el = document.head.querySelector<HTMLMetaElement>(selector);

  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }

  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string, hreflang?: string): void {
  const selector = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]`;
  let el = document.head.querySelector<HTMLLinkElement>(selector);

  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);

    if (hreflang) {
      el.setAttribute('hreflang', hreflang);
    }

    document.head.appendChild(el);
  }

  el.setAttribute('href', href);
}

function updateSocialImage(routePath: string, lng: Language, alt: string | undefined): void {
  const image = socialImage(routePath, lng, alt);
  upsertMeta('property', 'og:image', image.url);
  upsertMeta('property', 'og:image:alt', image.alt);
  upsertMeta('property', 'og:image:type', image.type);
  upsertMeta('property', 'og:image:width', image.width);
  upsertMeta('property', 'og:image:height', image.height);
  upsertMeta('name', 'twitter:image', image.url);
  upsertMeta('name', 'twitter:image:alt', image.alt);
}

/** Append a fresh meta element (for repeatable properties like og:locale:alternate). */
function appendMeta(property: string, content: string): void {
  const el = document.createElement('meta');
  el.setAttribute('property', property);
  el.setAttribute('content', content);
  document.head.appendChild(el);
}

/** Drop every hreflang alternate — called before re-emitting so stale ones don't survive SPA nav. */
function clearAlternates(): void {
  const stale = document.head.querySelectorAll('link[rel="alternate"][hreflang], meta[property="og:locale:alternate"]');

  for (const el of stale) {
    el.remove();
  }
}

/**
 * Manages document head SEO tags for the current route. Renders nothing.
 * Drop `<Seo title="…" description="…" path="/…" />` at the top of a page.
 *
 * For the localized marketing routes it emits per-language URLs: a self-referencing canonical, a full
 * set of `hreflang` alternates (every language + `x-default` → English), and `og:locale`. Other routes
 * canonicalize to their English root URL. This is the duplicate-content-safe multilingual setup Google
 * expects — distinct URLs tied together by reciprocal hreflang rather than many URLs of similar content.
 */
export function Seo({ title, description, path, noindex = false, imageAlt }: SeoProps): null {
  const { t } = useTranslation('seo');
  const lng = getLanguage();
  // `path` is optional, but every URL derived below needs one; only documentTitle cares whether the
  // caller actually supplied it (see the note there), so it takes the raw prop rather than this.
  const routePath = path ?? '/';
  const fullTitle = documentTitle(title, path, t('default.title'));
  const desc = description ?? t('default.description');
  const localized = LOCALIZED_PATHS.has(routePath);
  const canonical = localized ? localeUrl(lng, routePath) : `${SITE_URL}${routePath}`;
  // A non-localized route reached under a locale prefix (e.g. /es/templates, /fr/doc) is a duplicate
  // of its English root URL. The canonical already points there; noindexing the prefixed variant too
  // means only the single root URL can ever be indexed.
  const prefixedDuplicate =
    !localized &&
    typeof window !== 'undefined' &&
    LOCALE_PREFIXES.includes(window.location.pathname.split('/')[1] as Language);
  const effectiveNoindex = noindex || prefixedDuplicate;

  useEffect(() => {
    document.title = fullTitle;
    upsertMeta('name', 'description', desc);
    upsertMeta('name', 'robots', effectiveNoindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large');
    upsertMeta('property', 'og:title', fullTitle);
    upsertMeta('property', 'og:description', desc);
    upsertMeta('property', 'og:url', canonical);
    upsertMeta('property', 'og:locale', OG_LOCALE[localized ? lng : 'en']);
    updateSocialImage(routePath, lng, imageAlt);
    upsertMeta('name', 'twitter:title', fullTitle);
    upsertMeta('name', 'twitter:description', desc);
    upsertLink('canonical', canonical);

    clearAlternates();

    if (!localized || effectiveNoindex) {
      return;
    }

    // Reciprocal hreflang: one alternate per language plus x-default → English. Every localized URL
    // lists the same complete set (including itself), which is what Google requires.
    for (const { code } of LANGUAGES) {
      upsertLink('alternate', localeUrl(code, routePath), code);

      if (code !== lng) {
        appendMeta('og:locale:alternate', OG_LOCALE[code]);
      }
    }
    upsertLink('alternate', localeUrl('en', routePath), 'x-default');
  }, [fullTitle, desc, canonical, effectiveNoindex, localized, lng, routePath, imageAlt]);

  return null;
}
