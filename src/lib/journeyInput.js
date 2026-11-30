// What a visit record ("journey") may hold. Used by the browser, the API and
// the admin page. Only values from fixed lists and our own page addresses are
// kept: never text someone typed, the rest of an address, an IP address or
// browser details.
import { isRequestId } from '@/lib/bookingInput';

export const EVENTS = {
    page: 'Viewed',
    call: 'Tapped Call',
    whatsapp: 'Tapped WhatsApp',
    booking_start: 'Started booking',
    booking_vehicle: 'Reached vehicle step',
    booking_contact: 'Reached contact step',
    booking_sent: 'Booking sent',
};
export const ENQUIRIES = ['call', 'whatsapp', 'booking_sent'];

export const SOURCES = {
    'google-ads': 'Google Ads',
    google: 'Google',
    bing: 'Bing',
    search: 'Another search engine',
    social: 'Social media',
    site: 'Another website',
    direct: 'Direct or unknown',
};

const PAGES = {
    '/': 'Home',
    '/areas': 'All areas',
    '/booking': 'Booking page',
    '/booking/thank-you': 'Thank you page',
    '/about-us': 'About us',
    '/contact-us': 'Contact us',
    '/privacy-policy': 'Privacy policy',
    '/terms-of-service': 'Terms',
    '/sitemap-html': 'Sitemap',
    '/sitemap': 'Sitemap',
};
export const OTHER_PAGE = '/other';

/**
 * One of our page addresses, or "/other". A mistyped one could hold anything,
 * and one like /areas/jane-smith looks like a town page, so the browser and the
 * server each also check that the town is real (see townIn).
 */
export function cleanPath(path) {
    if (typeof path !== 'string' || path.length > 100) return OTHER_PAGE;
    const trimmed = path.replace(/\/+$/, '') || '/';
    return Object.hasOwn(PAGES, trimmed) || /^\/areas\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed) ? trimmed : OTHER_PAGE;
}

/** The town in a cleaned page address, or undefined if it isn't a town page. */
export function townIn(path) {
    return /^\/areas\/(.+)$/.exec(path)?.[1];
}

/** A page address as the admin page shows it. */
export function pageName(path) {
    if (Object.hasOwn(PAGES, path)) return PAGES[path];
    const town = townIn(path);
    if (!town) return 'Another page';
    return town.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
}

const SITES = [
    ['google', /(^|\.)google\.[a-z.]{2,6}$|^com\.google\.android\.googlequicksearchbox$/],
    ['bing', /(^|\.)bing\.com$/],
    ['search', /(^|\.)(duckduckgo\.com|ecosia\.org|qwant\.com|startpage\.com|search\.brave\.com|(search\.)?yahoo\.(com|co\.uk))$/],
    ['social', /(^|\.)(facebook\.com|instagram\.com|t\.co|x\.com|twitter\.com|tiktok\.com|youtube\.com|linkedin\.com|nextdoor\.(com|co\.uk)|reddit\.com)$/],
];

/** How a visit started. Only the kind of source is kept, not the address. */
export function sourceFrom(referrer, search, ownHost) {
    const params = new URLSearchParams(search);
    if (['gclid', 'gbraid', 'wbraid'].some((key) => params.has(key))) return 'google-ads';
    let host;
    try { host = new URL(referrer).hostname.toLowerCase(); } catch { return 'direct'; }
    const bare = (name) => name.replace(/^www\./, '');
    if (!host || bare(host) === bare(ownHost)) return 'direct';
    return SITES.find(([, pattern]) => pattern.test(host))?.[0] ?? 'site';
}

/** A new random ID. Unlike a booking's, it holds no time and is never shared with one. */
export function newJourneyId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Check one request: either an event to add, or a journey to delete.
 * @returns {{ id: string, forget: true } | { id: string, source: string,
 *            event: { type: string, path: string, n: number } } | null}
 */
export function parseJourney({ id, forget, type, path, n, source }) {
    if (!isRequestId(id)) return null;
    if (forget === true) return { id, forget: true };
    if (typeof type !== 'string' || !Object.hasOwn(EVENTS, type)) return null;
    if (!Number.isInteger(n) || n < 1 || n > 100_000) return null;
    const known = typeof source === 'string' && Object.hasOwn(SOURCES, source);
    return { id, source: known ? source : 'direct', event: { type, path: cleanPath(path), n } };
}
