import { unstable_cache } from 'next/cache';
import { connectToDatabase } from '@/lib/db';
import { getSiteUrl } from '@/lib/siteUrl';

export const SEO_CACHE_TAG = 'seo-settings';

async function fetchSeoDoc() {
    const { db } = await connectToDatabase();
    const doc = await db.collection('seo_settings').findOne({ _id: 'seo_config' });
    return doc || null;
}

// revalidate: false — never time-expire. This cache is consumed by every page's
// generateMetadata (via canonicalUrl), so a numeric revalidate here drags EVERY
// page's effective ISR revalidate down to that value and forces constant
// regeneration (= ISR writes). It is invalidated on demand via
// revalidateTag(SEO_CACHE_TAG) whenever SEO settings are saved (api/seo PUT).
const readCachedSeoDoc = unstable_cache(fetchSeoDoc, ['seo-settings-doc'], {
    tags: [SEO_CACHE_TAG],
    revalidate: false,
});

// Errors are caught outside the cache. Caught inside, one failed read would be
// stored as "no settings" and, with no expiry, would stay until the next save.
async function getCachedSeoDoc() {
    try {
        return await readCachedSeoDoc();
    } catch (err) {
        console.error('[seoSettings] DB read failed:', err);
        return null;
    }
}

export async function getCanonicalBaseUrl() {
    const fallback = getSiteUrl();
    const doc = await getCachedSeoDoc();
    try {
        const parsed = new URL(doc?.canonical_base_url || fallback);
        // "example.com:443" parses with "example.com:" as its scheme and has no
        // usable origin. The layout builds a URL from this value on every page.
        return /^https?:$/.test(parsed.protocol) ? parsed.origin : fallback;
    } catch {
        return fallback;
    }
}

export async function canonicalUrl(pathname = '/') {
    const base = await getCanonicalBaseUrl();
    if (!pathname || pathname === '/') return base;
    const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
    return `${base}${path}`;
}

const isSchemaObject = (value) =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0;

/** The stored schema: a non-empty object, or a list of them. Otherwise null. */
export async function getCustomSchemaMarkup() {
    const doc = await getCachedSeoDoc();
    const raw = doc?.schema_markup;
    if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
    try {
        const parsed = JSON.parse(raw);
        const items = Array.isArray(parsed) ? parsed : [parsed];
        return items.length > 0 && items.every(isSchemaObject) ? parsed : null;
    } catch (err) {
        console.error('[seoSettings] Invalid schema_markup JSON in DB, ignoring:', err.message);
        return null;
    }
}

export async function getRobotsDoc() {
    return getCachedSeoDoc();
}
