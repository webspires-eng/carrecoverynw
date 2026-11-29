// Builds the JSON-LD for public pages. Plain functions with no database or JSX,
// so tests/schema.test.mjs can check them directly.
//
// Rules (Google's general and per-feature structured data guidelines):
// - One business, with the same @id, name, URL and Romford address on every
//   page that prints it. A town is only ever an area served.
// - Only describe what visitors can see on the page. No prices, email or
//   arrival times, and no dates that the page does not show.
// - No aggregateRating: Google does not accept ratings aggregated from other
//   websites, or show stars for a business's reviews on its own site.
// - No geo: it means the business's own location, to 5+ decimal places. Only
//   the town is known, so a town-centre point would be a made-up address. Add
//   geo together with the street address if the owner ever publishes one.
import { getSiteUrl } from './siteUrl.js';

const DEFAULT_NAME = 'Car Recovery UK';
const DEFAULT_PHONE = '+447882507772';
const DEFAULT_LOGO = '/truckicon.png';

// Keep the same as the visible questions in HomeFAQSection.jsx. The tests fail
// if the two lists differ.
export const HOME_FAQS = [
    { q: "How long will it take to reach me?", a: "It depends on your location and the traffic. We'll give you an estimated arrival time when you call." },
    { q: "Do you cover motorway recovery?", a: "Yes, we specialize in emergency motorway recovery on all major UK motorways (M1, M6, M25, M5, etc). In an emergency, call 999 first. Tell us the road, your direction of travel and the nearest marker or junction." },
    { q: "How do I share my location on WhatsApp?", a: "Simply tap the '+' or paperclip icon in our WhatsApp chat, select 'Location', and then 'Send Your Current Location' for real-time navigation." },
    { q: "Can you recover low cars or sports cars?", a: "Yes, we use specialized flatbed recovery trucks and ramps designed for low-clearance vehicles. Flatbed loading helps protect low cars." },
    { q: "Can you tow my car to any garage or home address?", a: "Yes, we can recover your vehicle to any destination of your choice, whether it's your home address, a preferred local garage, or a dealership anywhere in the UK." },
    { q: "What payment methods do you accept?", a: "We accept all major credit/debit cards, bank transfers, and cash. You will receive a full receipt for your insurance or records." },
    { q: "Can I pre-book vehicle transportation?", a: "Absolutely. We offer scheduled vehicle transport for dealership pickups, car shows, or moving house. Call us for a customized quote." },
    { q: "Do you offer jump starts and battery assistance 24/7?", a: "Yes, we provide 24/7 jump start services. If your battery is dead, we'll get you started or recover you to a shop if a replacement is needed." },
    { q: "Will you keep me updated on the driver's ETA?", a: "Yes, we keep you updated throughout. You can call or message us on WhatsApp for an update." },
    { q: "What areas do you cover?", a: "We provide nationwide recovery services across the entire United Kingdom. From local breakdown assistance to long-distance transport, we have you covered." },
    { q: "What information do you need when I call?", a: "We need your exact location (postcode or landmark), vehicle type, the nature of the issue, and your intended destination." },
    { q: "Are you available 24/7 including bank holidays?", a: "Yes, we are open 24 hours a day, 365 days a year, including Christmas Day, New Year, and all Bank Holidays." },
    { q: "How much does car recovery cost?", a: "Costs depend on distance and complexity. We provide a firm quote before we dispatch, so you know exactly what you'll pay with no hidden fees." },
];

function text(value) {
    return typeof value === 'string' ? value.trim() : '';
}

/**
 * JSON for a <script type="application/ld+json"> tag. Escaping every "<" means
 * stored text such as "</script>" cannot close the tag. It is still the same JSON.
 */
export function serializeJsonLd(data) {
    return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** A list stored as an array or a JSON string. Anything else gives []. */
export function parseStoredList(value) {
    if (Array.isArray(value)) return value;
    if (typeof value !== 'string') return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/** UK number with its country code, as Google asks, e.g. +447882507772. */
export function toInternationalPhone(value) {
    const digits = String(value ?? '')
        .replace(/\(0\)/g, '')
        .replace(/\D/g, '')
        .replace(/^00/, '')
        .replace(/^44/, '')
        .replace(/^0/, '');
    return /^\d{9,10}$/.test(digits) ? `+44${digits}` : DEFAULT_PHONE;
}

function businessName(settings) {
    return text(settings?.business_name) || DEFAULT_NAME;
}

function businessId() {
    return `${getSiteUrl()}/#localbusiness`;
}

/** The one business entity. It never takes area data, so no town can get into it. */
export function buildBusinessSchema(settings) {
    const baseUrl = getSiteUrl();
    const logo = text(settings?.favicon) || DEFAULT_LOGO;
    return {
        '@context': 'https://schema.org',
        // schema.org has no type for vehicle recovery, and AutoRepair means a
        // car repair business.
        '@type': 'LocalBusiness',
        '@id': businessId(),
        name: businessName(settings),
        url: baseUrl,
        logo: /^https?:\/\//i.test(logo) ? logo : `${baseUrl}/${logo.replace(/^\/+/, '')}`,
        telephone: toInternationalPhone(settings?.phone),
        description: '24/7 vehicle recovery and breakdown service covering the UK.',
        address: {
            '@type': 'PostalAddress',
            addressLocality: 'Romford',
            addressCountry: 'GB',
        },
        areaServed: { '@type': 'Country', name: 'United Kingdom' },
        openingHoursSpecification: [{
            '@type': 'OpeningHoursSpecification',
            dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
            opens: '00:00',
            closes: '23:59',
        }],
    };
}

/** The site itself. Google reads this on the home page for the site name. */
export function buildWebSiteSchema(settings) {
    const baseUrl = getSiteUrl();
    return {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': `${baseUrl}/#website`,
        name: businessName(settings),
        url: baseUrl,
        publisher: { '@id': businessId() },
    };
}

function buildFaqSchema(faqs) {
    if (faqs.length === 0) return null;
    return {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: faqs.map(({ q, a }) => ({
            '@type': 'Question',
            name: q,
            acceptedAnswer: { '@type': 'Answer', text: a },
        })),
    };
}

function buildBreadcrumbSchema(items) {
    return {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: items.map(({ name, url }, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name,
            item: url,
        })),
    };
}

// Only the area's own questions, filled in the same way as FAQSection.jsx.
// Areas with none show FAQSection's built-in list, which is not available
// here, so they get no FAQ markup. A question that needs road names is left
// out when the area has none, so no other area's roads are used.
function areaFaqs(area, location) {
    const roads = parseStoredList(area.major_roads).slice(0, 3).join('/');
    const fill = (value) => value
        .replace(/{{location}}/g, () => location)
        .replace(/{{majorRoads}}/g, () => roads);

    return parseStoredList(area.custom_faqs)
        .map((faq) => ({
            q: text(faq?.question || faq?.q),
            a: text(faq?.answer || faq?.a),
        }))
        .filter(({ q, a }) => q && a)
        .filter(({ q, a }) => roads || !`${q}${a}`.includes('{{majorRoads}}'))
        .map(({ q, a }) => ({ q: fill(q), a: fill(a) }));
}

/** All JSON-LD for /areas/<slug>. */
export function buildAreaSchemas(area, settings) {
    const business = buildBusinessSchema(settings);
    const location = text(area?.name);
    const slug = text(area?.slug);
    if (!location || !slug) return [business];

    const baseUrl = getSiteUrl();
    const pageUrl = `${baseUrl}/areas/${slug}`;
    const pageName = `Car Recovery ${location}`;
    const serviceId = `${pageUrl}#service`;

    return [
        business,
        {
            '@context': 'https://schema.org',
            '@type': 'Service',
            '@id': serviceId,
            name: `Car Recovery in ${location}`,
            serviceType: 'Vehicle recovery',
            provider: { '@id': business['@id'] },
            areaServed: { '@type': 'Place', name: location },
            url: pageUrl,
        },
        // Not an Article: this is a service page with no author or dates shown.
        {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            '@id': `${pageUrl}#webpage`,
            name: text(area.h1_title).replace(/{{location}}/g, () => location) || pageName,
            url: pageUrl,
            mainEntity: { '@id': serviceId },
            inLanguage: 'en-GB',
        },
        buildFaqSchema(areaFaqs(area, location)),
        buildBreadcrumbSchema([
            { name: 'Home', url: baseUrl },
            { name: 'Areas We Cover', url: `${baseUrl}/areas` },
            { name: pageName, url: pageUrl },
        ]),
    ].filter(Boolean);
}

const PAGES = {
    home: {},
    about: { path: '/about-us', name: 'About Us', type: 'AboutPage' },
    contact: { path: '/contact-us', name: 'Contact Us', type: 'ContactPage' },
    areas: { path: '/areas', name: 'Areas We Cover', type: 'CollectionPage' },
    privacy: { path: '/privacy-policy', name: 'Privacy Policy' },
    terms: { path: '/terms-of-service', name: 'Terms of Service' },
};

// Google says the business does not need to be on every page. /areas has no
// footer, so a business address in the footer would not be visible there.
const BUSINESS_PAGES = ['home', 'about', 'contact'];

/** All JSON-LD for the home page and the fixed pages. */
export function buildPageSchemas(pageType, settings) {
    const page = Object.hasOwn(PAGES, pageType) ? PAGES[pageType] : null;
    if (!page) return [];

    const baseUrl = getSiteUrl();
    const schemas = [];

    if (BUSINESS_PAGES.includes(pageType)) {
        schemas.push(buildBusinessSchema(settings));
    }

    // Google needs at least two breadcrumb items, so the home page has none.
    if (pageType === 'home') {
        schemas.push(buildFaqSchema(HOME_FAQS));
        return schemas;
    }

    const pageUrl = `${baseUrl}${page.path}`;
    if (page.type) {
        schemas.push({
            '@context': 'https://schema.org',
            '@type': page.type,
            '@id': `${pageUrl}#webpage`,
            name: page.name,
            url: pageUrl,
            ...(BUSINESS_PAGES.includes(pageType) ? { mainEntity: { '@id': businessId() } } : {}),
            inLanguage: 'en-GB',
        });
    }
    schemas.push(buildBreadcrumbSchema([
        { name: 'Home', url: baseUrl },
        { name: page.name, url: pageUrl },
    ]));
    return schemas;
}
