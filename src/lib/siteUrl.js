const DEFAULT_SITE_URL = 'https://www.cartowingnearme.co.uk';

export function getSiteUrl() {
    const candidate = process.env.SITE_URL || DEFAULT_SITE_URL;

    try {
        const parsed = new URL(candidate);
        return parsed.origin;
    } catch {
        return DEFAULT_SITE_URL;
    }
}

export function absoluteUrl(pathname = '/') {
    const base = getSiteUrl();
    if (!pathname || pathname === '/') {
        return base;
    }

    const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
    return `${base}${normalizedPath}`;
}

// Indexable pages that are not areas. They have no stored edit date, so the
// sitemap gives them no lastmod.
const SITEMAP_PAGES = ['/', '/areas', '/about-us', '/contact-us', '/booking'];

// More areas than this stamped in the same minute means a bulk job (such as
// the link rebuild) wrote the date, so it says nothing about any one page.
const BULK_STAMP_LIMIT = 5;

function areaDate(area, now) {
    const value = area.updated_at || area.created_at;
    const date = value ? new Date(value) : null;
    return date && date.getTime() > 0 && date.getTime() <= now ? date : null;
}

// The day a page's main text really changed, as YYYY-MM-DD. Set by hand after
// a large rewrite, when every page was saved in one go and has no useful time.
function textDay(area, now) {
    const day = area.text_updated_on;
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
    const time = Date.parse(day);
    return time > 0 && time <= now && new Date(time).toISOString().startsWith(day) ? day : '';
}

/**
 * Build the XML sitemap. Google only uses lastmod when it is consistently
 * accurate, so a missing, invalid, future or bulk-stamped date is left out
 * rather than guessed. Google ignores priority and changefreq.
 * https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
 *
 * @param {string} baseUrl - Same origin as the pages' canonical URLs, no trailing slash
 * @param {Array<{slug: string, updated_at?: Date|string, created_at?: Date|string, text_updated_on?: string}>} areas
 */
export function buildSitemapXml(baseUrl, areas, now = Date.now()) {
    const minuteOf = (date) => Math.floor(date.getTime() / 60000);
    const dated = areas
        .filter((area) => area.slug)
        .map((area) => ({ slug: area.slug, date: areaDate(area, now), day: textDay(area, now) }));

    const perMinute = new Map();
    for (const { date } of dated) {
        if (date) perMinute.set(minuteOf(date), (perMinute.get(minuteOf(date)) || 0) + 1);
    }

    const urls = [
        ...SITEMAP_PAGES.map((path) => `    <url>\n        <loc>${baseUrl}${path}</loc>\n    </url>`),
        ...dated.map(({ slug, date, day }) => {
            const trusted = date && perMinute.get(minuteOf(date)) <= BULK_STAMP_LIMIT;
            const saved = trusted ? date.toISOString() : '';
            // A full time on the same day sorts after the plain date, so it wins.
            const latest = saved > day ? saved : day;
            const lastmod = latest ? `\n        <lastmod>${latest}</lastmod>` : '';
            const loc = `${baseUrl}/areas/${encodeURIComponent(slug).replace(/'/g, '%27')}`;
            return `    <url>\n        <loc>${loc}</loc>${lastmod}\n    </url>`;
        }),
    ];

    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>`;
}
