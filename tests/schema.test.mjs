// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    HOME_FAQS, buildAreaSchemas, buildBusinessSchema, buildPageSchemas,
    buildWebSiteSchema, parseStoredList, serializeJsonLd, toInternationalPhone,
} from '../src/lib/businessSchema.js';

process.env.SITE_URL = 'https://www.cartowingnearme.co.uk';
const BASE = process.env.SITE_URL;
const BUSINESS_ID = `${BASE}/#localbusiness`;

// Same shape as the live settings, including fields that must not be printed.
const settings = {
    business_name: 'Car Recovery UK',
    phone: '07882507772',
    email: 'info@example.com',
    address: 'West Midlands, UK',
    favicon: '/truckicon.png',
};
const faqs = [
    { question: 'Do you cover {{location}}?', answer: 'Yes, we cover {{location}} and the {{majorRoads}}.' },
    { question: 'Are you open at night?', answer: 'Yes, 24/7.' },
];
const romford = {
    name: 'Romford', slug: 'romford', county: null, region: 'West Midlands',
    h1_title: '24/7 Car Recovery & Emergency Towing in Romford',
    latitude: 51.5760462, longitude: 0.1822646,
    major_roads: ['A12', 'A127', 'A118', 'M25'], custom_faqs: faqs,
};
const birmingham = {
    name: 'Birmingham', slug: 'birmingham', county: 'West Midlands', region: 'West Midlands',
    latitude: 52.4796992, longitude: -1.9026911,
    major_roads: '["M6","M5","M42"]', custom_faqs: JSON.stringify(faqs),
};
const PAGE_TYPES = ['home', 'about', 'contact', 'areas', 'privacy', 'terms'];

const ofType = (schemas, type) => schemas.filter((schema) => schema['@type'] === type);
const faqPairs = (schemas) => ofType(schemas, 'FAQPage')
    .flatMap((schema) => schema.mainEntity)
    .map((item) => [item.name, item.acceptedAnswer.text]);

function assertOneBusiness(schemas) {
    const businesses = schemas.filter((schema) => schema['@id'] === BUSINESS_ID);
    assert.equal(businesses.length, 1);
    assert.deepEqual(businesses[0], buildBusinessSchema(settings));
}

function assertNothingBanned(schemas) {
    const json = JSON.stringify(schemas);
    for (const word of [
        'aggregateRating', 'HowTo', '"Article"', 'Person', 'datePublished', 'dateModified',
        'estimatedCost', 'priceRange', 'GeoCoordinates', 'GeoCircle', 'AutoRepair',
        'SearchAction', 'email', '"geo"', 'sameAs', 'West Midlands',
    ]) {
        assert.ok(!json.includes(word), `unexpected ${word}`);
    }
}

test('the business is in Romford, with no coordinates', () => {
    const business = buildBusinessSchema(settings);
    assert.equal(business['@id'], BUSINESS_ID);
    assert.equal(business.name, 'Car Recovery UK');
    assert.equal(business.url, BASE);
    assert.equal(business.telephone, '+447882507772');
    assert.deepEqual(business.address, {
        '@type': 'PostalAddress', addressLocality: 'Romford', addressCountry: 'GB',
    });
    assert.deepEqual(business.areaServed, { '@type': 'Country', name: 'United Kingdom' });
    assert.equal('geo' in business, false);
});

for (const area of [romford, birmingham]) {
    test(`${area.name} page: the town is only the area served`, () => {
        const schemas = buildAreaSchemas(area, settings);
        assertOneBusiness(schemas);
        assertNothingBanned(schemas);

        const [service] = ofType(schemas, 'Service');
        assert.deepEqual(service.areaServed, { '@type': 'Place', name: area.name });
        assert.deepEqual(service.provider, { '@id': BUSINESS_ID });
        assert.equal(service.url, `${BASE}/areas/${area.slug}`);
        assert.equal(ofType(schemas, 'WebPage')[0].mainEntity['@id'], service['@id']);
    });
}

test('a placeholder in the stored heading is filled in', () => {
    const schemas = buildAreaSchemas({ ...romford, h1_title: 'Car Recovery in {{location}}' }, settings);
    assert.equal(ofType(schemas, 'WebPage')[0].name, 'Car Recovery in Romford');
});

test('missing or invalid coordinates change nothing', () => {
    const expected = buildAreaSchemas(birmingham, settings);
    for (const [latitude, longitude] of [[undefined, undefined], [null, null], ['', ''], ['bad', 0]]) {
        assert.deepEqual(buildAreaSchemas({ ...birmingham, latitude, longitude }, settings), expected);
    }
});

test('FAQs stored as an array and as a JSON string give the same markup', () => {
    const fromArray = buildAreaSchemas({ ...birmingham, custom_faqs: faqs }, settings);
    const fromString = buildAreaSchemas({ ...birmingham, custom_faqs: JSON.stringify(faqs) }, settings);
    assert.deepEqual(fromArray, fromString);
    assert.deepEqual(faqPairs(fromArray), [
        ['Do you cover Birmingham?', 'Yes, we cover Birmingham and the M6/M5/M42.'],
        ['Are you open at night?', 'Yes, 24/7.'],
    ]);
});

test('FAQs stored with the short q and a keys also work', () => {
    const schemas = buildAreaSchemas({ ...romford, custom_faqs: [{ q: 'Q?', a: 'A.' }] }, settings);
    assert.deepEqual(faqPairs(schemas), [['Q?', 'A.']]);
});

test('no roads: a question that needs them is left out, not filled with other roads', () => {
    for (const major_roads of [undefined, null, [], '[]', '{bad']) {
        const schemas = buildAreaSchemas({ ...romford, major_roads }, settings);
        assert.deepEqual(faqPairs(schemas), [['Are you open at night?', 'Yes, 24/7.']]);
        assert.ok(!JSON.stringify(schemas).includes('M6/M5/M42'));
    }
});

test('malformed stored values leave out FAQ markup and nothing else', () => {
    const withoutFaqs = buildAreaSchemas({ ...romford, custom_faqs: [] }, settings);
    assert.equal(ofType(withoutFaqs, 'FAQPage').length, 0);
    for (const custom_faqs of ['{bad', '{}', 'null', '"text"', 42, {}, [null, 'x', { question: 1, answer: 2 }, { question: 'Q?' }]]) {
        assert.deepEqual(buildAreaSchemas({ ...romford, custom_faqs }, settings), withoutFaqs);
    }
    assert.deepEqual(parseStoredList(undefined), []);
});

test('malformed settings or area data never throw', () => {
    const badSettings = { business_name: {}, phone: 7, favicon: [] };
    assert.deepEqual(buildBusinessSchema(badSettings), buildBusinessSchema(undefined));
    assert.deepEqual(buildBusinessSchema(null), buildBusinessSchema({}));
    for (const area of [null, undefined, {}, { name: 5, slug: 'x' }, { name: 'X' }]) {
        assert.deepEqual(buildAreaSchemas(area, settings), [buildBusinessSchema(settings)]);
    }
    for (const pageType of [undefined, 'unknown', 'toString']) {
        assert.deepEqual(buildPageSchemas(pageType, settings), []);
    }
});

test('phone numbers get the UK country code', () => {
    for (const phone of ['07882507772', '0788 250 7772', '+44 7882 507772', '+44 (0)7882 507772', '447882507772', '00447882507772', '', null]) {
        assert.equal(toInternationalPhone(phone), '+447882507772');
    }
    assert.equal(toInternationalPhone('020 7946 0018'), '+442079460018');
});

test('stored text cannot close the script tag', () => {
    const attack = '</script><script>alert(1)</script><!-- $& $1';
    const schemas = buildAreaSchemas({
        ...romford, name: attack, h1_title: attack,
        custom_faqs: [{ question: `${attack} {{location}}`, answer: attack }],
    }, { ...settings, business_name: attack });
    for (const schema of schemas) {
        const json = serializeJsonLd(schema);
        assert.ok(!json.includes('<'));
        assert.deepEqual(JSON.parse(json), schema);
    }
    assert.deepEqual(faqPairs(schemas), [[`${attack} ${attack}`, attack]]);
});

test('fixed pages: the business is on home, about and contact only', () => {
    for (const pageType of PAGE_TYPES) {
        const schemas = buildPageSchemas(pageType, settings);
        assertNothingBanned(schemas);
        if (['home', 'about', 'contact'].includes(pageType)) {
            assertOneBusiness(schemas);
        } else {
            assert.ok(!JSON.stringify(schemas).includes(BUSINESS_ID));
        }
        for (const { itemListElement } of ofType(schemas, 'BreadcrumbList')) {
            assert.ok(itemListElement.length >= 2);
        }
    }
    assert.equal(ofType(buildPageSchemas('home', settings), 'BreadcrumbList').length, 0);
});

test('no page has two schemas of the same type', () => {
    // The components use @type as the React key.
    const pages = [buildAreaSchemas(romford, settings), ...PAGE_TYPES.map((type) => buildPageSchemas(type, settings))];
    for (const schemas of pages) {
        const types = schemas.map((schema) => schema['@type']);
        assert.equal(new Set(types).size, types.length);
    }
});

test('the WebSite schema points to the business and has no search box', () => {
    const site = buildWebSiteSchema(settings);
    assert.deepEqual(site.publisher, { '@id': BUSINESS_ID });
    assertNothingBanned([site]);
});

test('the home page FAQ markup matches the visible questions', () => {
    const source = readFileSync(new URL('../src/components/HomeFAQSection.jsx', import.meta.url), 'utf8');
    const list = source.match(/const faqs = (\[[\s\S]*?\n {4}\]);/);
    assert.ok(list, 'could not find the list in HomeFAQSection.jsx; update this test');
    const visible = new Function(`return ${list[1]}`)();
    assert.deepEqual(HOME_FAQS, visible);
    assert.deepEqual(faqPairs(buildPageSchemas('home', settings)), visible.map(({ q, a }) => [q, a]));
});
