// Run with: npm test
// Renders the real pages, with the database and Next's own components replaced,
// and checks the text that visitors see. Also checks the content tool's rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { renderToReadableStream } from 'react-dom/server';
import ts from 'typescript';

const SRC = new URL('../src/', import.meta.url);
const STUBS = {
    '@/lib/db': `export const connectToDatabase = async () => ({ db: { collection: () => ({
        findOne: async () => ({ _id: 'x', ...globalThis.testArea }),
        find: () => ({ toArray: async () => [] }) }) } });`,
    '@/lib/settings': `export const getSettings = async () => ({ business_name: 'Car Recovery UK',
        phone: '07882507772', whatsapp: '447882507772', address: 'United Kingdom', ...globalThis.testSettings });`,
    '@/lib/areas': 'export const getAllActiveSlugs = async () => []; export const readAreaList = (read) => read();',
    '@/lib/services': 'export const getServices = async () => globalThis.testServices || [];',
    '@/lib/recoveries': 'export const getRecoveries = async () => globalThis.testRecoveries || [];',
    '@/lib/seoSettings': 'export const canonicalUrl = async (path) => path;',
    'next/navigation': 'export const notFound = () => { throw new Error("not found"); };',
    'next/link': `import { createElement } from 'react';
        export default ({ prefetch, ...props }) => createElement('a', props);`,
    'next/image': `import { createElement } from 'react';
        export default (props) => createElement('img', props);`,
};

registerHooks({
    resolve(specifier, context, next) {
        if (Object.hasOwn(STUBS, specifier)) return { url: `stub:${specifier}`, shortCircuit: true };
        if (specifier.endsWith('.css')) return { url: 'stub:css', shortCircuit: true };
        if (context.parentURL?.startsWith('stub:')) return next(specifier, { ...context, parentURL: import.meta.url });
        if (specifier.startsWith('@/')) {
            const base = new URL(specifier.slice(2), SRC).href;
            const url = ['', '.js', '.jsx', '.ts'].map((ext) => base + ext).find((u) => /\.\w+$/.test(u) && existsSync(new URL(u)));
            return { url, shortCircuit: true };
        }
        return next(specifier, context);
    },
    load(url, context, next) {
        if (url.startsWith('stub:')) {
            return { format: 'module', shortCircuit: true, source: STUBS[url.slice(5)] || '' };
        }
        if (url.startsWith(SRC.href)) {
            const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
                compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
                fileName: url.replace(/\.js$/, '.jsx'),
            });
            return { format: 'module', shortCircuit: true, source: outputText };
        }
        return next(url, context);
    },
});

process.env.SITE_URL = 'https://www.cartowingnearme.co.uk';
const { default: AreaPage, generateMetadata } = await import('@/app/areas/[slug]/page.jsx');
const { default: HomePage } = await import('@/app/page.jsx');
const { default: AboutPage, metadata: aboutMetadata } = await import('@/app/about-us/page.jsx');
const { default: ContactPage, metadata: contactMetadata } = await import('@/app/contact-us/page.jsx');
const { SettingsProvider } = await import('@/components/SettingsProvider.jsx');
const { getRecoveryCards, hasUnconfirmedClaim, isServiceDescription, RECOVERY_EXAMPLES } = await import('@/components/recoveryCards.jsx');
const { SHOW_TESTIMONIALS, SHOW_RECOVERY_STORIES } = await import('@/components/unconfirmedContent.jsx');
const audit = await import('@/lib/contentAudit.js');

// The stored address is "United Kingdom".
const settings = {
    business_name: 'Car Recovery UK', phone: '07882507772', whatsapp: '447882507772', address: 'United Kingdom',
};

async function render(element) {
    const errors = [];
    const stream = await renderToReadableStream(
        createElement(SettingsProvider, { settings }, element),
        { onError: (error) => { errors.push(error); } },
    );
    await stream.allReady;
    const html = await new Response(stream).text();
    assert.deepEqual(errors, []);
    return html;
}
const visible = (html) => html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
const faqMarkup = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1]))
    .filter((schema) => schema['@type'] === 'FAQPage')
    .flatMap((schema) => schema.mainEntity);

async function renderArea(area = {}) {
    globalThis.testArea = { name: 'Leeming', slug: 'leeming', is_active: true, ...area };
    return render(await AreaPage({ params: Promise.resolve({ slug: globalThis.testArea.slug }) }));
}

const pages = {
    home: async () => render(await HomePage()),
    about: async () => render(await AboutPage()),
    contact: async () => render(await ContactPage()),
    area: () => renderArea(),
};
const QUOTE_NAMES = [...['TestimonialsSection', 'HomeTestimonialsSection']
    .map((file) => readFileSync(new URL(`components/${file}.jsx`, SRC), 'utf8')).join('\n')
    .matchAll(/name: "([^"]+)"/g)].map((m) => m[1]);

// ── Pages ─────────────────────────────────────────────────────────────────

for (const [name, load] of Object.entries(pages)) {
    test(`${name} page: based in Romford, with no other base and one phone number`, async () => {
        const html = await load();
        const text = visible(html);
        assert.match(text, /Based in Romford, covering the whole UK/);
        assert.doesNotMatch(text, /West Midlands|Headquarters|Find Us|Official Business NAP|Primary Service Area|never far away|local dispatch|M6\/M5\/M42/);
        assert.doesNotMatch(html.replace(/\D/g, ''), /07786738432/);
        for (const [, number] of html.matchAll(/href="tel:([^"]+)"/g)) assert.equal(number, '07882507772');
    });
}

test('contact page: both main phone numbers are call links, even if stored with spaces', async () => {
    const links = (html) => html.slice(0, html.indexOf('<footer')).match(/<a href="tel:07882507772"[^>]*>[^<]+<\/a>/g) || [];
    assert.equal(links(await pages.contact()).length, 2);
    globalThis.testSettings = { phone: '0788 250 7772' };
    try {
        const found = links(await pages.contact());
        assert.equal(found.length, 2);
        for (const link of found) assert.match(link, />0788 250 7772</);
    } finally {
        delete globalThis.testSettings;
    }
});

for (const name of ['home', 'area']) {
    test(`${name} page: only the hero image loads first, at its real size (800x533)`, async () => {
        const images = (await pages[name]()).match(/<img[^>]*>/g);
        const [hero, ...rest] = images.sort((a, b) => b.includes('hero-image') - a.includes('hero-image'));
        for (const attribute of [/width="800"/, /height="533"/, /loading="eager"/, /fetchPriority="high"/i]) assert.match(hero, attribute);
        assert.doesNotMatch(hero, /priority="true"|preload/);
        for (const image of rest) assert.doesNotMatch(image, /hero-image|loading="eager"|fetchPriority/i);
    });
}

// Wording the owner has not confirmed, or that nobody could promise.
const REMOVED = [
    /\b\d+ ?(?:-|to) ?\d+ ?min|\b\d+ min|\bminutes\b|60 seconds|arrive in less|average (?:arrival|response)/i,
    /\b(?:rapid|swift|fast|immediate|instant|priority) (?:response|dispatch|assistance|quote|estimate)|same rapid|instantly|dispatch[^.]*immediately/i,
    /nearest (?:truck|driver)|driver nearest|fast, |fast and reliable|never far/i,
    /damage-free|100%|guaranteed|zero stress|without scratching|same condition|no delays/i,
    /most reliable|\bleader\b|premier|cheap/i,
    /dmca|your-id-here|Car Recovery NW/i,
];

test('no shared text has the removed promises, in pages, FAQ markup or metadata', async () => {
    const texts = [JSON.stringify([aboutMetadata, contactMetadata])];
    globalThis.testArea = { name: 'Leeming', slug: 'leeming' };
    texts.push(JSON.stringify(await generateMetadata({ params: Promise.resolve({ slug: 'leeming' }) })));
    for (const load of Object.values(pages)) {
        const html = await load();
        texts.push(visible(html), JSON.stringify(faqMarkup(html)), (html.match(/(?:alt|title|aria-label)="[^"]*"/g) || []).join('\n'));
        assert.doesNotMatch(html, /dmca/i);
    }
    for (const text of texts) {
        for (const pattern of REMOVED) {
            assert.equal(text.match(pattern)?.[0], undefined, `found in: ${text.slice(0, 80)}`);
        }
    }
});

test('the neutral arrival wording, opening hours and safety advice are shown', async () => {
    for (const load of Object.values(pages)) {
        assert.match(visible(await load()), /We'll give you an estimated arrival time when you call/);
    }
    for (const name of ['home', 'area']) {
        const text = visible(await pages[name]());
        assert.match(text, /Available 24\/7/);
        assert.match(text, /Turn on your hazard lights immediately/);
        assert.match(text, /Flatbed loading helps protect low cars/);
    }
});

for (const name of ['home', 'area']) {
    test(`${name} page: shows the rating, but no quotes, photos or review link`, async () => {
        const html = await pages[name]();
        const text = visible(html);
        assert.equal(SHOW_TESTIMONIALS, false);
        assert.ok(QUOTE_NAMES.length >= 21, 'the testimonial data must be kept');
        assert.match(text, /5\.0 Rated on Google \(1,207 Reviews\)/);
        for (const person of new Set(QUOTE_NAMES)) assert.ok(!text.includes(person), person);
        assert.doesNotMatch(html, /testimonial-slide|testimonial_woman|testimonial-1|profile-2|View all|google\.com\/maps"/);
        assert.doesNotMatch(text, /Verified/i);
    });

    test(`${name} page: the recovery section has six cards and no past jobs`, async () => {
        const html = await pages[name]();
        const text = visible(html);
        assert.equal(SHOW_RECOVERY_STORIES, false);
        assert.equal(html.match(/class="recovery-card /g).length, 6);
        assert.doesNotMatch(text, /Real Recoveries|Real Results|Birmingham City Centre|Solihull to London|Safe Destination/);
        assert.doesNotMatch(html, /recovery-meta/);
    });
}

test('area page: the town is shown only as an area we cover', async () => {
    const text = visible(await renderArea());
    assert.match(text, /Service Area Map .*Area We Cover Leeming & Surrounding Areas/);
    assert.match(text, /We cover the whole of the UK/);
    assert.match(text, /Fully Insured Covering Leeming/);
    assert.doesNotMatch(text, /While we focus on|based in Leeming/i);
});

test('area page: with no roads or nearby areas, none are made up', async () => {
    for (const value of [undefined, null, '', '[]', [], '{bad', 'null', {}]) {
        const html = await renderArea({ major_roads: value, nearby_areas: value, bottom_content: '<p>Near {{majorRoads}}.</p>' });
        const text = visible(html);
        assert.doesNotMatch(text, /M6|M42|Birmingham|Wolverhampton|Major Routes|undefined|null/);
        assert.doesNotMatch(html, /class="(?:priority-areas|roads-list)"/);
        assert.match(text, /Motorway Recovery \(nearby main roads\)/);
        assert.match(text, /Near nearby main roads\./);
    }
});

test('area page: stored lists that are broken or empty use the shared services and cards', async () => {
    globalThis.testServices = [{ title: 'Shared service', description: 'Shared text.' }];
    globalThis.testRecoveries = [{ icon_name: 'Battery', description: 'Our shared jump start service can help you.' }];
    try {
        for (const value of [undefined, null, '{bad', '{}', '[]', []]) {
            const text = visible(await renderArea({ custom_services: value, custom_recoveries: value }));
            assert.match(text, /Shared service/);
            assert.match(text, /Our shared jump start service/);
        }
    } finally {
        delete globalThis.testServices;
        delete globalThis.testRecoveries;
    }
    const text = visible(await renderArea({ custom_services: [null, 'x', { title: 5 }], custom_recoveries: [null, 7, {}] }));
    assert.match(text, /Emergency Breakdown Recovery/);
    assert.match(text, /Vehicle will not start/);
});

test('area page: bad FAQ entries are skipped and the markup matches the visible text', async () => {
    const custom_faqs = [
        null, 'x', 7, { question: 1, answer: {} }, { question: 'No answer?' },
        { question: 'Do you cover {{location}}? ', answer: ' Yes, e.g. the {{majorRoads}}. Trucks need 1.9m clearance. Call us' },
        { q: 'Short keys?', a: 'Yes!' },
    ];
    const html = await renderArea({ custom_faqs, major_roads: ['A1(M)', 'A684'] });
    const text = visible(html);
    const markup = faqMarkup(html);
    assert.equal(markup.length, 2);
    assert.equal(html.match(/class="faq-item /g).length, 2);
    for (const { name, acceptedAnswer } of markup) {
        assert.ok(text.includes(name), name);
        assert.ok(text.includes(acceptedAnswer.text), acceptedAnswer.text);
    }

    // With nothing usable, visitors see the built-in questions, with no markup.
    const fallback = await renderArea({ custom_faqs: [null, {}] });
    assert.match(visible(fallback), /How long will it take to reach me in Leeming\?/);
    assert.equal(faqMarkup(fallback).length, 0);
});

// ── Recovery cards ────────────────────────────────────────────────────────

test('stored cards that read like a job are replaced', () => {
    for (const story of [
        'A representative Beacon Hill Road callout involved a car that would not restart.',
        'Attended a flat battery recovery in {{location}} after a vehicle failed to start. Our technician provided a jump start service.',
        'Locked wheel recovery completed in {{location}} near {{majorRoads}}. Our service keeps you safe.',
        'A driver broke down near {{majorRoads}}. We loaded the car and took it to a garage of your choice.',
        'Example case: a van lost power on the A4142. Our recovery service can help you.',
        'A non-running classic car needs moving from Bury Road to a workshop. Our service suits you.',
        'We completed a jump start for a stranded driver. Our service can help you too.',
        'Specialist low clearance recovery. Recovered safely near {{majorRoads}} after suspension failure. Our service can help you.',
        'Vehicle transport arranged in {{location}} for a non-running car. Our service can help you.',
        'Our team regularly helps drivers near the station. You can call us.',
        '', null, undefined, 5, {},
    ]) {
        assert.equal(isServiceDescription(story), false, String(story));
        assert.deepEqual(getRecoveryCards([{ icon_name: 'Battery', description: story }])[0], RECOVERY_EXAMPLES[0]);
    }
});

test('a stored service description keeps its text, but not its title, place or status', () => {
    const stored = [{
        type: 'Flat Battery', location_text: '{{location}} City Centre', status_text: 'Damage-Free', icon_name: 'Battery',
        description: 'Our jump start service in {{location}} can help if your car will not start on the {majorRoads}.',
    }];
    const [card] = getRecoveryCards(stored, { location: 'Ripon', roads: 'A61' });
    assert.equal(card.description, 'Our jump start service in Ripon can help if your car will not start on the A61.');
    assert.equal(card.title, 'Vehicle will not start');
    assert.equal('status' in card, false);

    // The switch brings the stored card back.
    const [story] = getRecoveryCards(stored, { location: 'Ripon', roads: 'A61', showStories: true });
    assert.equal(story.title, 'Ripon City Centre');
    assert.equal(story.status, 'Damage-Free');
});

test('stored cards with a time, a guarantee or a local base are replaced', () => {
    const start = 'Our recovery service can help you in {{location}}. ';
    const show = (text) => getRecoveryCards([{ icon_name: 'Battery', description: start + text }], { location: 'Ripon' })[0];
    for (const claim of [
        'We take it to a garage within 45 minutes.', 'We get there within minutes.', 'Our team arrives quickly.',
        'Help reaches you fast.', 'We respond immediately.', 'We offer an immediate roadside response.',
        'Loading is damage-free.', 'We load it without causing further damage.', 'We prevent underbody damage.',
        'We guarantee careful loading.', 'It is 100% safe.', 'You get safe loading every time.',
        'Our local recovery team can help.', 'We use local knowledge.', 'Our trucks are based nearby, based in {{location}}.',
        'Call our {{location}} recovery team.', 'Our team in {location} can help.', 'We send the nearest truck.',
    ]) {
        assert.deepEqual(show(claim), RECOVERY_EXAMPLES[0], claim);
    }
    for (const fine of [
        'We are open 24 hours a day.', 'Soft straps help reduce the risk of damage.', 'We can take it to a local garage.',
        'We help {{location}} drivers.', 'Our service in {{location}} uses flatbed trucks.',
    ]) {
        assert.ok(show(fine).description.startsWith('Our recovery service can help you in Ripon.'), fine);
    }
    for (const { title, description } of RECOVERY_EXAMPLES) {
        assert.equal(hasUnconfirmedClaim(`${title} ${description}`, 'Ripon'), false);
    }
});

test('the built-in examples do not read like jobs', () => {
    for (const { title, description } of RECOVERY_EXAMPLES) {
        assert.doesNotMatch(`${title} ${description}`, /\b(?:was|were|we (?:recovered|helped|attended)|completed|guaranteed|damage-free)\b/i);
    }
});

// ── Content tool ───────────────────────────────────────────────────────────

const contexts = [
    { area: 'Leeds', county: 'West Yorkshire', majorRoads: ['M1', 'A61 Scott Hall Road'], nearbyAreas: ['Morley', 'Pudsey'] },
    { area: 'Romford', county: '', majorRoads: ['A12', 'M25 Junction 28'], nearbyAreas: ['Hornchurch'] },
    { area: 'Fleet', county: 'Hampshire', majorRoads: [], nearbyAreas: [] },
];
const leeds = contexts[0];
const problems = (text, ctx = leeds) => audit.findContentProblems(text, ctx);

test('the built-in text passes its own checks', () => {
    for (const ctx of contexts) {
        for (const item of [...audit.buildServices(ctx), ...audit.buildFaqs(ctx)]) {
            for (const value of Object.values(item)) assert.deepEqual(problems(value, ctx), [], value);
        }
        assert.deepEqual(problems(audit.buildBottomContent(ctx), { ...ctx, html: true }), []);
    }
    assert.ok(!audit.buildBottomContent(contexts[1]).includes('including Romford'));
});

test('false bases and other invented claims are rejected', () => {
    const rejected = {
        'false local base': [
            'We are an independent recovery operator based near Leeds.', 'The Services We Run From Leeds',
            'A local tow truck driver from Leeds is on the way.', 'We are based in <strong>Leeds</strong>.',
            'We are based&nbsp;in Leeds.', 'We are a Leeds‑based team.', 'We are based in Romford and Leeds.',
            'Our Leeds depot is open.', 'Our drivers in Leeds can help.', 'The Morley yard is ready.',
            'We send the closest tow truck.', 'Trucks are dispatched from Pudsey.', 'We have a yard nearby.',
            'Our drivers live nearby.', 'We are never far away.', 'We have a hub in Morley.',
        ],
        'local knowledge': ['Our operators know Leeds street by street.', 'Our team knows the side streets.'],
        'invented job': ['We recovered a van last week.', 'We regularly help on the M1.', 'A typical call-out is a flat battery.', 'The car was loaded onto a flatbed.'],
        'invented staff or fleet': ['We employ the drivers.', 'Our driver Dave will help.', 'We have 12 trucks.', 'We never subcontract.'],
        'response time': ['We arrive in 30 minutes.', 'Allow 30 to 60 mins.', 'Allow half an hour.', 'We offer a rapid response.', 'We dispatch a truck immediately.'],
        'price claim': ['Recovery costs £60.', 'No hidden fees.', 'We are the cheapest option.'],
        'unconfirmed credential': ['Operators are DBS-checked.', 'We are fully insured.', 'Police-instructed recovery.'],
        'guarantee or superlative': ['Damage-free loading.', 'It is 100% safe.', 'We guarantee it.'],
        comparison: ['We beat national recovery companies.'],
        'review claim': ['1000+ verified reviews.', 'We have 1000+ reviews.', 'Drivers in Leeds gave us a 5.0 rating.', 'A 4.9 rating.'],
        'road not on file': ['Call us from the A64.', 'Call us from the A1(M).'],
        'junction not on file': ['Join at junction 43.'],
        'other phone number': ['Call 0778 673 8432.', 'Call 0778<b></b>&nbsp;673-8432.', 'Call +44 7786 738432.'],
        'link or email': ['See https://example.com', 'Email info@example.com'],
        'HTML not allowed': ['<p>Text</p>', '<script>alert(1)</script>'],
    };
    for (const [rule, examples] of Object.entries(rejected)) {
        for (const text of examples) {
            assert.ok(problems(text).some((p) => p.rule === rule), `${rule}: ${text} gave ${JSON.stringify(problems(text))}`);
        }
    }
    for (const html of ['<p onclick="x">Text</p>', '<script>alert(1)</script>', '<a>Text</a>', '<img src=x']) {
        assert.ok(problems(html, { ...leeds, html: true }).some((p) => p.rule === 'HTML not allowed'), html);
    }
});

test('true and general wording is accepted', () => {
    for (const text of [
        'We are based in Romford and cover the whole of the UK, including Leeds.',
        'Based in Romford, Car Recovery UK covers Leeds and Morley.',
        'We have a 5.0 rating from 1,207 Google reviews.',
        'Call 0788 250 7772. In England, National Highways is on 0300 123 5000. In danger, call 999.',
        'If the wheel hub is damaged, the method depends on the vehicle.',
        'The method is based on the fault. You may be on the M1 or A61.',
        'An Audi A3 may need a different loading angle.',
        'We cover Leeds. Vehicle transport from Leeds can be arranged.',
        'If you do not know the road name, send a location pin.',
        'We can take the vehicle to a garage of your choice.',
    ]) {
        assert.deepEqual(problems(text), [], text);
    }
});

test('the prompt gives the facts and never asks for what the checks reject', () => {
    const prompt = audit.REWRITE_SYSTEM_PROMPT;
    for (const fact of Object.values(audit.BUSINESS_FACTS)) assert.ok(prompt.includes(fact), fact);
    assert.doesNotMatch(prompt, /at least \d+ words|minimum \d+ words|plausible|3,000|beats national|fully insured|real recovery scenarios|as if you are/i);
});

test('only missing fields are flagged and filled, never short ones', async () => {
    const full = {
        name: 'Leeds', custom_services: [{ title: 'A', description: 'Short.' }],
        custom_faqs: [{ question: 'Q?', answer: 'A.' }], bottom_content: '<p>Short.</p>',
    };
    assert.equal(audit.auditArea(full).is_thin, false);
    assert.equal((await audit.rewriteArea(full, { useLlm: false })).skipped, true);

    const { update, fieldsUpdated } = await audit.rewriteArea({ ...full, custom_faqs: null }, { useLlm: false });
    assert.deepEqual(fieldsUpdated, ['custom_faqs']);
    assert.deepEqual(Object.keys(update).sort(), ['custom_faqs', 'updated_at']);
});

test('a malformed model reply is rejected, not replaced with the template', () => {
    const draft = [{ question: 'Q?', answer: 'A.' }];
    assert.deepEqual(
        audit.parseRewrittenItems('```json\n[{"question":" New? ","answer":"B.","extra":1}]\n```', draft),
        [{ question: 'New?', answer: 'B.' }],
    );
    for (const reply of ['sorry', '{}', '[]', '[null]', '[{"question":"Q?"}]', '[{"question":"Q?","answer":" "}]']) {
        assert.throws(() => audit.parseRewrittenItems(reply, draft), /nothing saved/);
    }
});
