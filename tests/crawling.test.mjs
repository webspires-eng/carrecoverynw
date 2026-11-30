// Run with: npm test
// Covers the Google Indexing API shutdown, sitemap, canonicals, the layout's
// JSON-LD and noindex headers.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const SRC = new URL('../src/', import.meta.url);

// Load the real route, page, layout and link engine files. The database,
// Next's cache and after(), fonts, CSS and visible components are fakes.
globalThis.__calls = [];
const record = (name) => `export const ${name} = (...a) => { globalThis.__calls.push(['${name}', ...a]); };`;
// Next's cache needs this set before any Next file loads.
globalThis.AsyncLocalStorage = AsyncLocalStorage;
globalThis.__next = await import('next/server.js');
const fakes = {
    'next/server': `export const { NextResponse, NextRequest } = globalThis.__next;
        export const after = (task) => globalThis.__afterTasks.push(task);`,
    '@/lib/db': 'export const connectToDatabase = async () => ({ db: globalThis.__db });',
    '@/lib/logger': `${record('logActivity')}`,
    'next/cache': `${record('revalidatePath')} ${record('revalidateTag')}
        export const unstable_cache = (fn, ...rest) => (...args) =>
            (globalThis.__realCache ? globalThis.__realCache(fn, ...rest) : fn)(...args);`,
    '@/lib/settings': "export const getSettings = async () => ({ business_name: 'Car Recovery UK', phone: '07882507772' });",
    'next/font/google': "export const Rubik = () => ({ variable: 'font' });",
};
const FAKE_COMPONENT = `export default () => null;
    export const SettingsProvider = ({ children }) => children;`;

function fakeFor(specifier) {
    if (fakes[specifier]) return fakes[specifier];
    if (/^(@\/components\/|\.\/\w+Client$)/.test(specifier)) return FAKE_COMPONENT;
    return specifier.endsWith('.css') ? 'export {};' : null;
}

registerHooks({
    resolve(specifier, context, next) {
        const fake = fakeFor(specifier);
        if (fake) return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
        if (specifier.startsWith('@/')) {
            const found = ['.js', '.jsx', '.ts']
                .map((extension) => new URL(specifier.slice(2) + extension, SRC))
                .find((url) => existsSync(url));
            return next(found.href, context);
        }
        if (specifier === './src/lib/areaRedirects') return next(new URL('lib/areaRedirects.ts', SRC).href, context);
        if (/^next\/(link|navigation)$/.test(specifier)) return next(`${specifier}.js`, context);
        return next(specifier, context);
    },
    load(url, context, next) {
        if (!url.endsWith('.jsx')) return next(url, context);
        const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
            compilerOptions: {
                jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext,
            },
        });
        return { format: 'module', source: outputText, shortCircuit: true };
    },
});

process.env.SESSION_SECRET = 'test-secret-that-is-long-enough-for-hmac-0123456789';
process.env.ADMIN_PASSCODE ||= '12345678';

const load = (path) => import(new URL(path, SRC).href);
const { createSessionToken, SESSION_COOKIE } = await load('lib/adminSession.js');
const { NextRequest } = await import('next/server.js');
const { buildSitemapXml } = await load('lib/siteUrl.js');

async function request(path, { method = 'POST', body, admin = true, headers = {} } = {}) {
    const cookie = admin ? { cookie: `${SESSION_COOKIE}=${await createSessionToken()}` } : {};
    return new NextRequest(`https://example.test${path}`, {
        method,
        headers: { ...cookie, ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
}

beforeEach(() => {
    globalThis.__calls = [];
    globalThis.__afterTasks = [];
    globalThis.__db = { collection: () => { throw new Error('the database must not be used'); } };
    globalThis.fetch = () => { throw new Error('no network call is allowed'); };
});

test('no file in src or scripts can reach the Indexing API', () => {
    for (const dir of ['src', 'scripts']) {
        const root = new URL(`../${dir}/`, import.meta.url);
        for (const file of readdirSync(root, { recursive: true })) {
            if (!/\.(m?js|jsx|tsx?)$/.test(file)) continue;
            const code = readFileSync(new URL(file, root), 'utf8');
            assert.doesNotMatch(code, /indexing\.googleapis|auth\/indexing|urlNotifications/, `${dir}/${file}`);
        }
    }
});

test('cron keeps its secret check and answers 200 with submission off', async () => {
    process.env.CRON_SECRET = 'cron-secret';
    const { GET } = await load('app/api/cron/indexing/route.js');
    const call = async (headers) => GET(await request('/api/cron/indexing', { method: 'GET', admin: false, headers }));

    assert.equal((await call({})).status, 401);
    assert.equal((await call({ authorization: 'Bearer wrong' })).status, 401);

    const res = await call({ authorization: 'Bearer cron-secret' });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.submissionDisabled, true);
    assert.match(data.message, /off/);
});

test('the redirect check does nothing unless a secret is set and sent', async () => {
    const { GET } = await load('app/api/cron/redirects/route.js');
    const call = async (authorization) => GET(await request('/api/cron/redirects', {
        method: 'GET', admin: false, headers: authorization === undefined ? {} : { authorization },
    }));
    const fetched = [];
    globalThis.fetch = async (url) => {
        fetched.push(String(url));
        return new Response('<loc>https://example.test/a</loc>', { status: 200 });
    };

    const saved = process.env.CRON_SECRET;
    try {
        for (const secret of [undefined, '', '   ']) {
            if (secret === undefined) delete process.env.CRON_SECRET;
            else process.env.CRON_SECRET = secret;
            for (const header of [undefined, '', 'Bearer', 'Bearer ', 'Bearer undefined', `Bearer ${secret}`]) {
                assert.equal((await call(header)).status, 401, `${secret} / ${header}`);
            }
            // Real headers lose spaces at the end, so also send the exact text.
            const exact = { headers: { get: () => `Bearer ${secret}` } };
            assert.equal((await GET(exact)).status, 401, `${secret} / exact`);
        }
        process.env.CRON_SECRET = 'cron-secret';
        assert.equal((await call()).status, 401);
        assert.equal((await call('Bearer wrong')).status, 401);
        assert.deepEqual(fetched, []);

        const res = await call('Bearer cron-secret');
        assert.equal(res.status, 200);
        assert.equal((await res.json()).total, 1);
        assert.equal(fetched.length, 2);
    } finally {
        if (saved === undefined) delete process.env.CRON_SECRET;
        else process.env.CRON_SECRET = saved;
    }
});

test('admin routes need a session, send nothing and keep the history', async () => {
    const single = await load('app/api/indexing/route.js');
    const bulk = await load('app/api/indexing/bulk/route.js');
    const cases = [
        [single, { url: 'https://example.test/areas/romford' }],
        [single, { urls: ['https://example.test/'] }],
        [bulk, { action: 'run', batchSize: 5 }],
        [bulk, { action: 'retry-failed' }],
        [bulk, { action: 'reset' }],
    ];
    for (const [route, body] of cases) {
        assert.equal((await route.POST(await request('/api/x', { body, admin: false }))).status, 401);

        const data = await (await route.POST(await request('/api/x', { body }))).json();
        assert.equal(data.success, false);
        assert.match(data.error, /Submission to Google is off/);
        assert.match(data.message, /Submission to Google is off/);
    }
    assert.equal((await bulk.GET(await request('/api/x', { method: 'GET', admin: false }))).status, 401);
});

test('the admin status screen still gets the past history', async () => {
    const { GET } = await load('app/api/indexing/bulk/route.js');
    const rows = {
        areas: [{ slug: 'romford' }],
        indexing_submissions: [{ url: 'https://www.cartowingnearme.co.uk/areas/romford', status: 'submitted' }],
    };
    globalThis.__db = {
        collection: (name) => ({
            find: () => ({ toArray: async () => rows[name], project: () => ({ toArray: async () => rows[name] }) }),
            countDocuments: async () => 0,
        }),
    };
    const data = await (await GET(await request('/api/x', { method: 'GET' }))).json();
    assert.equal(data.success, true);
    assert.equal(data.submitted, 1);
    assert.equal(data.items.find((i) => i.url.endsWith('/romford')).status, 'submitted');
    assert.equal(data.submissionDisabled, true);
});

// A small in-memory areas collection: just the operations these routes use.
function setAreas(docs) {
    const matches = (doc, filter) => Object.entries(filter).every(([key, want]) => {
        if (key === '$and') return want.every((f) => matches(doc, f));
        if (key === '$or') return want.some((f) => matches(doc, f));
        if (want?.$in) return want.$in.includes(doc[key]);
        if (want?.$nin) return !want.$nin.includes(doc[key]);
        if (want?.$ne !== undefined) return String(doc[key]) !== String(want.$ne);
        return Array.isArray(doc[key]) ? doc[key].includes(want) : String(doc[key]) === String(want);
    });
    const updateOne = async (filter, { $set }, { upsert } = {}) => {
        const doc = docs.find((d) => matches(d, filter));
        if (doc) Object.assign(doc, $set);
        else if (upsert) docs.push({ ...$set });
        return { upsertedCount: !doc && upsert ? 1 : 0 };
    };
    globalThis.__db = {
        collection: () => ({
            updateOne,
            findOne: async (filter) => structuredClone(docs.find((d) => matches(d, filter)) || null),
            find: (filter) => {
                const toArray = async () => structuredClone(docs.filter((d) => matches(d, filter)));
                return { toArray, sort: () => ({ toArray }) };
            },
            insertOne: async (doc) => { docs.push({ ...doc, _id: 'new-id' }); return { insertedId: 'new-id' }; },
            deleteOne: async (filter) => { docs.splice(docs.findIndex((d) => matches(d, filter)), 1); },
            bulkWrite: async (ops) => {
                for (const op of ops) await updateOne(op.updateOne.filter, op.updateOne.update);
                return { modifiedCount: ops.length };
            },
        }),
    };
    return (slug) => docs.find((d) => d.slug === slug);
}

const OLD = new Date('2026-01-01T00:00:00Z');
const ID = '0123456789abcdef01234567';
// Areas in a line, about 1.1 km apart.
const makeArea = (slug, position, links, extra = {}) => ({
    slug, name: slug, is_active: true, latitude: 51.5 + position / 100, longitude: 0.1,
    nearby_areas_slugs: links, internal_links_from: [], updated_at: OLD, ...extra,
});
const refreshed = () => globalThis.__calls
    .filter(([name]) => name.startsWith('revalidate'))
    .map(([, target]) => target);
const LISTS = ['areas', '/areas', '/sitemap.xml', '/sitemap-html', '/sitemap'];

test('POST /api/areas needs a valid session before it reads anything', async () => {
    const { POST } = await load('app/api/areas/route.js');
    const expired = await createSessionToken(Date.now() - 30 * 24 * 60 * 60 * 1000);
    for (const cookie of ['', `${SESSION_COOKIE}=forged`, `${SESSION_COOKIE}=${expired}`]) {
        const req = await request('/api/areas', { admin: false, headers: { cookie } });
        req.json = () => { throw new Error('the body must not be read'); };
        const res = await POST(req);
        assert.equal(res.status, 401);
        // The add-area page shows this text and keeps the draft.
        assert.deepEqual(await res.json(), { success: false, error: 'You must be signed in to do that.' });
    }

    const area = setAreas([]);
    const res = await POST(await request('/api/areas', { body: { slug: 'ely', name: 'Ely' } }));
    assert.equal(res.status, 200);
    assert.equal((await res.json()).id, 'new-id');
    assert.equal(area('ely').is_active, true);
});

test('a new or imported area shows straight away, here and in every list', async () => {
    const { POST: create } = await load('app/api/areas/route.js');
    const { POST: importAreas } = await load('app/api/areas/bulk/route.js');

    setAreas([]);
    globalThis.__calls = [];
    assert.equal((await create(await request('/x', { body: { slug: 'ely', name: 'Ely' } }))).status, 200);
    assert.deepEqual(refreshed().sort(), ['/areas/ely', ...LISTS].sort());

    // One new area, one existing area, and one redirected address that is skipped.
    setAreas([makeArea('ely', 0, [])]);
    globalThis.__calls = [];
    const areas = [{ name: 'Soham' }, { slug: 'ely', name: 'Ely' }, { slug: AREA_REDIRECTS[0].from, name: 'Old' }];
    assert.equal((await (await importAreas(await request('/x', { body: { areas } }))).json()).skipped, 1);
    assert.deepEqual(refreshed().sort(), ['/areas/soham', '/areas/ely', ...LISTS].sort());

    // Nothing saved, so nothing to refresh.
    globalThis.__calls = [];
    await importAreas(await request('/x', { body: { areas: areas.slice(2) } }));
    assert.deepEqual(refreshed(), []);
});

test('an empty row in an import is reported, and the saved rows still refresh', async () => {
    const { POST: importAreas } = await load('app/api/areas/bulk/route.js');
    const area = setAreas([]);
    const areas = [{ name: 'Soham' }, null, { slug: 'ely', name: 'Ely' }];
    const res = await importAreas(await request('/x', { body: { areas } }));
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual([data.inserted, data.skipped, data.errors.length], [2, 1, 1]);
    assert.ok(area('soham') && area('ely'));
    assert.deepEqual(refreshed().sort(), ['/areas/soham', '/areas/ely', ...LISTS].sort());
});

test('refreshing everything covers every area and every list', async () => {
    const { POST } = await load('app/api/admin/revalidate-all/route.js');
    setAreas([makeArea('ely', 0, []), makeArea('off', 1, [], { is_active: false })]);
    assert.equal((await (await POST(await request('/x'))).json()).success, true);
    assert.deepEqual(refreshed().sort(), ['/areas/ely', '/', '/robots.txt', ...LISTS].sort());
});

test('both HTML sitemaps leave out pages kept out of search', async () => {
    const { readFileSync: read } = await import('node:fs');
    for (const file of ['app/sitemap/page.jsx', 'app/sitemap-html/page.jsx']) {
        assert.match(read(new URL(file, SRC), 'utf8'), /\.find\(\{ is_active: true, noindex: \{ \$ne: true \}/, file);
    }
});

test('switching off, renaming or deleting an area refreshes it and every list', async () => {
    const { PUT, DELETE } = await load('app/api/areas/[id]/route.js');
    const params = Promise.resolve({ id: ID });
    const cases = [
        [PUT, { is_active: false }, ['/areas/ely'], 0],
        [PUT, { slug: 'ely-city' }, ['/areas/ely', '/areas/ely-city'], 1],
        [DELETE, undefined, ['/areas/ely'], 0],
    ];
    for (const [handler, body, pages, tasks] of cases) {
        setAreas([makeArea('ely', 0, [], { _id: ID })]);
        assert.equal((await handler(await request('/x', { body, admin: false }), { params })).status, 401);
        assert.deepEqual(refreshed(), []);

        const res = await handler(await request('/x', { body }), { params });
        assert.equal((await res.json()).success, true);
        assert.deepEqual(refreshed().sort(), [...pages, ...LISTS].sort());
        assert.equal(globalThis.__afterTasks.length, tasks);
        globalThis.__calls = [];
        globalThis.__afterTasks = [];
    }
});

test('publishing keeps its links and cache steps, and only dates visible changes', async () => {
    const { runPublishPipeline } = await load('lib/publishPipeline.js');
    const area = setAreas([
        makeArea('a', 0, ['b', 'switched-off']),
        makeArea('b', 1, [], { nearby_areas: ['a'] }),
        makeArea('switched-off', 2, [], { is_active: false }),
    ]);

    const result = await runPublishPipeline('a');
    assert.equal(result.success, true);
    assert.deepEqual(area('a').nearby_areas_slugs, ['b']);
    assert.deepEqual(area('a').internal_links_from, ['b']);
    assert.equal(area('a').updated_at, OLD, 'only a hidden link went away');
    assert.deepEqual(area('b').nearby_areas_slugs, ['a']);
    assert.notEqual(area('b').updated_at, OLD, 'b gained a visible link');
    for (const target of ['/areas/a', '/areas/b', ...LISTS]) assert.ok(refreshed().includes(target), target);
    assert.ok(globalThis.__calls.some(([name, action]) => name === 'logActivity' && action === 'area_publish'));

    area('a').nearby_areas_slugs = [];
    await runPublishPipeline('a');
    assert.notEqual(area('a').updated_at, OLD, 'a gained a visible link');
});

test('a change only admins can see does not move the date, and links never repeat', async () => {
    const { reverseLink_UpdateExistingPages } = await load('lib/internalLinking.ts');
    const full = ['new', 'c1', 'c2', 'c3', 'c4', 'c5'];
    const area = setAreas([
        makeArea('existing', 0, full, { nearby_areas: ['new'] }),
        makeArea('new', 1, []),
        ...[2, 3, 4, 5, 6].map((n) => makeArea(`c${n - 1}`, n, ['new'])),
    ]);
    await reverseLink_UpdateExistingPages('new', 'new', 51.51, 0.1);
    assert.deepEqual(area('existing').nearby_areas_slugs, full);
    assert.deepEqual(area('existing').internal_links_from, ['new']);
    assert.equal(area('existing').updated_at, OLD);
});

test('rebuilding all links only dates areas whose visible links change', async () => {
    const { POST } = await load('app/api/admin/rebuild-all-links/route.js');
    const area = setAreas([
        makeArea('same', 0, ['changed']),
        makeArea('changed', 1, []),
        makeArea('no-geo', 0, [], { latitude: null }),
        makeArea('no-geo-linked', 0, ['same'], { latitude: null }),
        makeArea('switched-off', 2, ['same'], { is_active: false }),
    ]);
    const res = await POST(await request('/x'));
    assert.equal((await res.json()).success, true);
    assert.equal(area('same').updated_at, OLD);
    assert.deepEqual(area('same').internal_links_from, ['changed']);
    assert.notEqual(area('changed').updated_at, OLD);
    assert.equal(area('no-geo').updated_at, OLD);
    assert.deepEqual(area('no-geo-linked').nearby_areas_slugs, []);
    assert.notEqual(area('no-geo-linked').updated_at, OLD);
    assert.deepEqual(area('switched-off').nearby_areas_slugs, ['same']);
});

// Every handler that can change something must check who is calling first,
// unless it is on this list of public ones.
test('every POST, PUT, PATCH and DELETE is guarded or meant to be public', () => {
    const publicRoutes = ['auth/login POST', 'auth/logout POST', 'bookings POST', 'bookings/draft POST', 'dvla POST', 'journey POST'];
    const root = new URL('app/api/', SRC);
    const unguarded = [];
    for (const file of readdirSync(root, { recursive: true })) {
        if (!/route\.(jsx?|tsx?)$/.test(file)) continue;
        const code = readFileSync(new URL(file, root), 'utf8');
        for (const [, method, body] of code.matchAll(
            /export async function (POST|PUT|PATCH|DELETE)\([^)]*\) \{([\s\S]*?)\n\}/g
        )) {
            const [firstStep] = body.replace(/\/\/.*/g, '').trim().split('\n');
            if (!/await (adminGuard|requireAdmin|guard)\(req(uest)?(, 'write')?\);$/.test(firstStep)) {
                unguarded.push(`${file.replace(/\/route\.\w+$/, '')} ${method}`);
            }
        }
    }
    assert.deepEqual(unguarded.sort(), publicRoutes);
});

const BASE = 'https://www.cartowingnearme.co.uk';
const entry = (xml, loc) => xml.split('<url>').find((part) => part.includes(`<loc>${loc}</loc>`));

test('sitemap lists the main pages without a made-up lastmod', () => {
    const xml = buildSitemapXml(BASE, [{ slug: 'romford', updated_at: '2026-11-01T10:00:00Z' }]);
    for (const path of ['/', '/areas', '/about-us', '/contact-us', '/booking']) {
        assert.ok(entry(xml, BASE + path), path);
        assert.doesNotMatch(entry(xml, BASE + path), /lastmod/);
    }
    assert.match(entry(xml, `${BASE}/areas/romford`), /<lastmod>2026-11-01T10:00:00\.000Z<\/lastmod>/);
    assert.doesNotMatch(xml, /changefreq|priority|privacy-policy|thank-you|signin/);
});

test('sitemap leaves out missing, invalid, future and bulk-stamped dates', () => {
    const bulk = Array.from({ length: 20 }, (_, i) => ({
        slug: `bulk-${i}`, updated_at: new Date(Date.UTC(2026, 9, 14, 13, 53, 23, 758 + (i % 2))),
    }));
    const xml = buildSitemapXml(BASE, [
        ...bulk,
        { slug: 'none', updated_at: null },
        { slug: 'bad', updated_at: 'not a date' },
        { slug: 'future', updated_at: '2999-01-01T00:00:00Z' },
        { slug: 'edited', updated_at: '2026-11-02T09:30:00Z' },
    ]);
    assert.equal(xml.match(/<loc>/g).length, 5 + 24);
    assert.equal(xml.match(/<lastmod>/g).length, 1);
    assert.match(entry(xml, `${BASE}/areas/edited`), /2026-11-02T09:30:00\.000Z/);
});

test('sitemap uses the day the text changed, unless a later edit is known', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    const bulk = Array.from({ length: 10 }, (_, i) => ({
        slug: `bulk-${i}`, updated_at: '2026-10-14T13:53:23Z', text_updated_on: '2026-11-29',
    }));
    const later = { slug: 'later', updated_at: '2026-11-30T08:00:00Z', text_updated_on: '2026-11-29' };
    const sameDay = { slug: 'same-day', updated_at: '2026-11-29T08:00:00Z', text_updated_on: '2026-11-29' };
    const earlier = { slug: 'earlier', updated_at: '2026-11-02T09:30:00Z', text_updated_on: '2026-11-29' };
    const bad = ['2026-12-02', '2026-02-30', '29/11/2026', '2026-11-29<', 20261129, new Date(now), { $gt: '' }, '']
        .map((text_updated_on, i) => ({ slug: `bad-${i}`, text_updated_on }));

    const xml = buildSitemapXml(BASE, [...bulk, later, sameDay, earlier, ...bad], now);
    const lastmod = (slug) => entry(xml, `${BASE}/areas/${slug}`).match(/<lastmod>(.*)<\/lastmod>/)?.[1];
    for (const { slug } of bulk) assert.equal(lastmod(slug), '2026-11-29');
    assert.equal(lastmod('later'), '2026-11-30T08:00:00.000Z');
    assert.equal(lastmod('same-day'), '2026-11-29T08:00:00.000Z');
    assert.equal(lastmod('earlier'), '2026-11-29');
    for (const { slug } of bad) assert.equal(lastmod(slug), undefined, slug);
});

function setSeoDoc(seoDoc) {
    const area = { _id: 'id', slug: 'romford', name: 'Romford' };
    globalThis.__db = {
        collection: (name) => ({
            findOne: async () => (name === 'seo_settings' ? seoDoc : area),
            find: () => ({ toArray: async () => [area] }),
        }),
    };
}

const metadataOf = async (path) => {
    const page = await load(path);
    const props = { params: Promise.resolve({ slug: 'romford' }) };
    return page.generateMetadata ? page.generateMetadata(props) : page.metadata;
};

const { resolveAlternates } = (await import('next/dist/lib/metadata/resolvers/resolve-basics.js')).default;
const { resolveOpenGraph } = (await import('next/dist/lib/metadata/resolvers/resolve-opengraph.js')).default;

// The real layout and page metadata, through Next's own resolvers. This also
// fails if a Next.js upgrade changes the behaviour the layout relies on.
test('every page type has its own canonical', async () => {
    setSeoDoc({ canonical_base_url: BASE });
    const root = await metadataOf('app/layout.jsx');
    const pages = [
        ['/', 'app/page.jsx', BASE],
        ['/areas', 'app/areas/page.jsx'],
        ['/areas/romford', 'app/areas/[slug]/page.jsx'],
        ['/about-us', 'app/about-us/page.jsx'],
        ['/contact-us', 'app/contact-us/page.jsx'],
        ['/privacy-policy', 'app/privacy-policy/page.jsx'],
        ['/terms-of-service', 'app/terms-of-service/page.jsx'],
        ['/booking', 'app/booking/layout.jsx'],
        ['/booking/thank-you', 'app/booking/thank-you/page.jsx'],
    ];
    for (const [path, file, expected = BASE + path] of pages) {
        // Each level's alternates and openGraph replace the ones above it.
        const section = path.startsWith('/booking/') ? await metadataOf('app/booking/layout.jsx') : {};
        const page = { ...root, ...section, ...(await metadataOf(file)) };
        const args = [root.metadataBase, Promise.resolve(path), { trailingSlash: false }];
        assert.equal((await resolveAlternates(page.alternates, ...args)).canonical.url, expected, path);
        assert.equal(String((await resolveOpenGraph(page.openGraph, ...args, null)).url), expected, path);
    }
});

test('the thank-you page is noindex, and no main page is', async () => {
    setSeoDoc(null);
    assert.equal((await metadataOf('app/booking/thank-you/page.jsx')).robots.index, false);
    for (const file of ['layout', 'page', 'areas/page', 'areas/[slug]/page', 'about-us/page', 'contact-us/page', 'booking/layout']) {
        assert.equal((await metadataOf(`app/${file}.jsx`))?.robots, undefined, file);
    }
});

test('a bad canonical setting or a database failure falls back to the site URL', async () => {
    const { getCanonicalBaseUrl } = await load('lib/seoSettings.js');
    for (const value of [undefined, null, '', '   ', 'not a url', 'www.example.com:443', 42]) {
        setSeoDoc({ canonical_base_url: value });
        assert.equal(await getCanonicalBaseUrl(), BASE, String(value));
        assert.equal(String((await metadataOf('app/layout.jsx')).alternates.canonical), `${BASE}/`);
    }
    globalThis.__db = { collection: () => { throw new Error('database down'); } };
    assert.equal(await getCanonicalBaseUrl(), BASE);
});

async function layoutScripts(schemaMarkup) {
    setSeoDoc({ schema_markup: schemaMarkup });
    const { default: RootLayout } = await load('app/layout.jsx');
    const html = renderToStaticMarkup(await RootLayout({ children: 'page content' }));
    assert.match(html, /page content/);
    return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => m[1]);
}

test('the layout prints only the shared WebSite schema by default', async () => {
    const { buildWebSiteSchema } = await load('lib/businessSchema.js');
    const { getSettings } = await import('@/lib/settings');
    const expected = [buildWebSiteSchema(await getSettings())];
    const unusable = [
        undefined, null, '', '  ', '{broken', 'null', '5', 'true', '"text"', '{}', '[]', '[{}]', '[null]', { a: 1 },
    ];
    for (const value of unusable) {
        assert.deepEqual((await layoutScripts(value)).map((s) => JSON.parse(s)), expected, String(value));
    }
});

test('a usable stored schema is printed and cannot close its script tag', async () => {
    const stored = { '@type': 'Thing', name: '</script><script>alert(1)</script>' };
    for (const value of [stored, [stored]]) {
        const scripts = await layoutScripts(JSON.stringify(value));
        assert.equal(scripts.length, 2);
        assert.ok(!scripts[1].includes('<'));
        assert.deepEqual(JSON.parse(scripts[1]), value);
    }
});

test('only API responses and the thank-you page get a noindex header', async () => {
    const { default: config } = await import('../next.config.ts');
    const noindex = (await config.headers())
        .filter((rule) => rule.headers.some((h) => h.key === 'X-Robots-Tag' && h.value === 'noindex'))
        .map((rule) => rule.source);
    assert.deepEqual(noindex, ['/api/:path*', '/booking/thank-you']);

    const { pathToRegexp } = (await import('next/dist/compiled/path-to-regexp/index.js')).default;
    const blocked = (path) => noindex.some((source) => pathToRegexp(source).test(path));
    assert.ok(blocked('/api/og'));
    assert.ok(blocked('/booking/thank-you'));
    for (const path of ['/', '/areas', '/areas/romford', '/about-us', '/contact-us', '/booking']) {
        assert.ok(!blocked(path), path);
    }
});

const { AREA_REDIRECTS, currentAreaSlugs } = await load('lib/areaRedirects.ts');
const OLD_SLUGS = AREA_REDIRECTS.map(({ from }) => from);

test('only the seven approved pages redirect, with no chains', () => {
    assert.deepEqual(Object.fromEntries(AREA_REDIRECTS.map(({ from, to }) => [from, to])), {
        'king-s-lynn': 'kings-lynn',
        hull: 'kingston-upon-hull',
        newcastle: 'newcastle-upon-tyne',
        newark: 'newark-on-trent',
        kingston: 'kingston-upon-thames',
        letchworth: 'letchworth-garden-city',
        'royal-tunbridge-wells': 'tunbridge-wells',
    });
    assert.equal(AREA_REDIRECTS.length, 7);
    assert.ok(AREA_REDIRECTS.every(({ to }) => !OLD_SLUGS.includes(to)));
});

// Runs an address through every redirect in next.config.ts, in Next's real
// order (its own trailing-slash rule comes first). nginx is not included.
async function followRedirects(start) {
    const { default: config } = await import('../next.config.ts');
    const { default: loadCustomRoutes } = (await import('next/dist/lib/load-custom-routes.js')).default;
    const { getPathMatch } = (await import('next/dist/shared/lib/router/utils/path-match.js')).default;
    const { matchHas, prepareDestination } = (
        await import('next/dist/shared/lib/router/utils/prepare-destination.js')
    ).default;
    const { modifyRouteRegex } = (await import('next/dist/lib/redirect-status.js')).default;
    const { redirects } = await loadCustomRoutes({ redirects: config.redirects, trailingSlash: false, basePath: '' });
    const hops = [];
    let url = new URL(start);
    while (hops.length < 5) {
        let next = null;
        for (const rule of redirects) {
            const query = Object.fromEntries(url.searchParams);
            // The same options as buildCustomRoute() in Next's router.
            let params = getPathMatch(rule.source, {
                strict: true, removeUnnamedParams: true, sensitive: false,
                regexModifier: rule.internal ? undefined : (regex) => modifyRouteRegex(regex, ['/_next']),
            })(url.pathname);
            if (params && (rule.has || rule.missing)) {
                const found = matchHas({ headers: { host: url.host } }, query, rule.has, rule.missing);
                params = found && { ...params, ...found };
            }
            if (!params) continue;
            assert.equal(rule.permanent, true);
            const { newUrl, parsedDestination: to } = prepareDestination({
                appendParamsToQuery: false, destination: rule.destination, params, query,
            });
            next = new URL(to.hostname ? `https://${to.hostname}${to.pathname}` : newUrl, url);
            next.search = new URLSearchParams(to.query).toString();
            break;
        }
        if (!next) break;
        hops.push(next.href);
        url = next;
    }
    return hops;
}

test('each old address reaches its kept page in one permanent hop', async () => {
    for (const { from, to } of AREA_REDIRECTS) {
        for (const host of [BASE, BASE.replace('www.', '')]) {
            for (const path of [`/areas/${from}`, `/area/${from}`]) {
                assert.deepEqual(await followRedirects(host + path), [`${BASE}/areas/${to}`], host + path);
            }
        }
        assert.deepEqual(await followRedirects(`${BASE}/areas/${to}`), []);
    }
    assert.deepEqual(await followRedirects(`${BASE}/areas/Hull?gclid=1`), [`${BASE}/areas/kingston-upon-hull?gclid=1`]);
    // Next removes the slash first, so this takes two hops unless nginx handles it.
    assert.equal((await followRedirects(`${BASE}/areas/hull/`)).length, 2);
});

test('the other redirects still work, and similar addresses are left alone', async () => {
    const apex = BASE.replace('www.', '');
    for (const [start, end] of [
        [`${apex}/`, `${BASE}/`],
        [`${apex}/areas/romford`, `${BASE}/areas/romford`],
        [`${apex}/area/romford`, `${BASE}/areas/romford`],
        [`${apex}/area`, `${BASE}/areas`],
        [`${BASE}/area/romford`, `${BASE}/areas/romford`],
        [`${BASE}/area`, `${BASE}/areas`],
        [`${BASE}/index.php`, `${BASE}/`],
        [`${BASE}/areas/romford/`, `${BASE}/areas/romford`],
    ]) assert.deepEqual(await followRedirects(start), [end], start);

    for (const path of [
        '/', '/areas', '/areas/hullbridge', '/areas/newcastle-under-lyme', '/areas/kingston-bagpuize-with-southmoor',
        '/areas/hull/x', '/hull', '/api/areas/hull',
    ]) assert.deepEqual(await followRedirects(BASE + path), [], path);
});

test('place names link to the kept page, but an unclear Kingston does not', async () => {
    const { matchNameToSlug } = await load('lib/slugMatcher.ts');
    const kept = AREA_REDIRECTS.map(({ to }) => to);
    for (const all of [kept, [...OLD_SLUGS, ...kept]]) {
        for (const [name, slug] of [
            ['Hull', 'kingston-upon-hull'],
            ['City of Hull', 'kingston-upon-hull'],
            ['Newcastle', 'newcastle-upon-tyne'],
            ['Newark', 'newark-on-trent'],
            ['Letchworth', 'letchworth-garden-city'],
            ['Royal Tunbridge Wells', 'tunbridge-wells'],
            ["King's Lynn", 'kings-lynn'],
            ['king-s-lynn', 'kings-lynn'],
            ['Kingston upon Thames', 'kingston-upon-thames'],
            ['Kingston', null],
            ['Newcastle-under-Lyme', null],
        ]) assert.equal(matchNameToSlug(name, all), slug, name);
    }
    assert.equal(matchNameToSlug('Hull', OLD_SLUGS), null, 'never links to an old page');
});

test('a list links each page once and still shows every name once', async () => {
    const { buildSubAreasHTML } = await load('lib/slugMatcher.ts');
    const slugs = ['newcastle-upon-tyne', 'durham', 'gateshead', 'st-albans'];
    const names = [
        'Newcastle', 'Durham', 'Newcastle upon Tyne', 'DURHAM', 'City of Durham', 'Gateshead',
        'Saint Albans', 'St Albans', 'Nowhere',
    ];
    const result = buildSubAreasHTML(names, slugs, 'gateshead');
    assert.deepEqual(result.html.map(({ name, slug }) => [name, slug]), [
        ['Newcastle', 'newcastle-upon-tyne'],
        ['Durham', 'durham'],
        ['Newcastle upon Tyne', null],
        ['City of Durham', null],
        ['Gateshead', null],
        ['Saint Albans', 'st-albans'],
        ['St Albans', null],
        ['Nowhere', null],
    ]);
    assert.deepEqual([result.linked, result.total], [3, 8]);

    // Each list starts again.
    assert.equal(buildSubAreasHTML(['Newcastle upon Tyne'], slugs, 'durham').html[0].slug, 'newcastle-upon-tyne');
});

test('names never link to the five mixed-up pages, which still open', async () => {
    const { buildSubAreasHTML, matchNameToSlug } = await load('lib/slugMatcher.ts');
    const mixed = ['beeston', 'boughton', 'bourton', 'avon', 'brough'];
    const similar = ['beeston-hill', 'boughton-monchelsea', 'bourton-on-the-water', 'stratford-upon-avon', 'broughton'];
    const slugs = [...mixed, ...similar];
    const names = ['Beeston', 'BOUGHTON', ' Bourton ', 'City of Avon', 'Brough'];
    for (const name of names) assert.equal(matchNameToSlug(name, slugs), null, name);
    assert.deepEqual(
        buildSubAreasHTML(names, slugs, 'ely').html,
        names.map((name) => ({ name: name.trim(), slug: null }))
    );
    for (const slug of similar) assert.equal(matchNameToSlug(slug.replaceAll('-', ' '), slugs), slug);

    // An area page only opens if its slug is in this list.
    setAreas(mixed.map((slug, i) => makeArea(slug, i, [])));
    const { getAllActiveSlugs } = await load('lib/areas.js');
    assert.deepEqual(await getAllActiveSlugs(), mixed);
});

test('stored nearby links use the kept page, once, and drop Kingston', () => {
    assert.deepEqual(
        currentAreaSlugs(['hull', 'kingston', 'beverley', 'kingston-upon-hull', null, 5, 'ely'], 'ely'),
        ['kingston-upon-hull', 'beverley']
    );
    assert.deepEqual(currentAreaSlugs(['hull', 'beverley'], 'kingston-upon-hull'), ['beverley']);
    for (const bad of [null, undefined, 'hull', {}]) assert.deepEqual(currentAreaSlugs(bad, 'x'), []);
});

// The old records stay switched on here, to check the code does not rely on
// the database change.
const bothPages = () => AREA_REDIRECTS.flatMap(({ from, to }, i) => [
    makeArea(from, i, []), makeArea(to, i, OLD_SLUGS),
]);

test('old pages stay out of sitemaps, the slug list, nearby links and new links', async () => {
    setAreas(bothPages());
    const oldLinks = new RegExp(`/areas/(${OLD_SLUGS.join('|')})(?![a-z0-9-])`);

    const xml = await (await (await load('app/sitemap.xml/route.js')).GET()).text();
    assert.ok(xml.includes('/areas/kingston-upon-hull<'));
    assert.doesNotMatch(xml, oldLinks);

    for (const file of ['app/sitemap/page.jsx', 'app/sitemap-html/page.jsx']) {
        // The HTML sitemap passes its list to BasicPage as a prop.
        const page = await (await load(file)).default();
        const html = renderToStaticMarkup(page.props.content || page);
        assert.ok(html.includes('"/areas/kingston-upon-hull"'), file);
        assert.doesNotMatch(html, oldLinks, file);
    }

    const { getAllActiveSlugs } = await load('lib/areas.js');
    assert.deepEqual((await getAllActiveSlugs()).filter((slug) => OLD_SLUGS.includes(slug)), []);

    const linking = await load('lib/internalLinking.ts');
    const found = [
        ...(await linking.calculateNearestAreas('kings-lynn')).map(({ slug }) => slug),
        ...(await linking.buildSlugMap()).keys(),
    ];
    assert.deepEqual(found.filter((slug) => OLD_SLUGS.includes(slug)), []);

    const nearby = await import(new URL('components/NearbyAreasSection.jsx', SRC).href);
    const html = renderToStaticMarkup(await nearby.default({
        currentSlug: 'beverley', currentName: 'Beverley', nearbyAreasSlugs: ['hull', 'kingston-upon-hull', 'kingston'],
    }));
    assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), ['/areas/kingston-upon-hull']);
});

test('publishing a kept page does not add its link twice or change the date', async () => {
    const { reverseLink_UpdateExistingPages } = await load('lib/internalLinking.ts');
    const area = setAreas([makeArea('beverley', 0, ['hull']), makeArea('kingston-upon-hull', 1, [])]);
    await reverseLink_UpdateExistingPages('kingston-upon-hull', 'Kingston upon Hull', 51.51, 0.1);
    assert.equal(area('beverley').updated_at, OLD);
    assert.deepEqual(area('beverley').nearby_areas_slugs, ['hull']);
});

test('admin cannot create, import, switch on, rename to or publish an old slug', async () => {
    const { POST: create } = await load('app/api/areas/route.js');
    const { POST: importAreas } = await load('app/api/areas/bulk/route.js');
    const { PUT } = await load('app/api/areas/[id]/route.js');
    const { runPublishPipeline } = await load('lib/publishPipeline.js');
    const params = Promise.resolve({ id: ID });
    const save = async (body) => PUT(await request('/x', { body }), { params });

    for (const { from, to } of AREA_REDIRECTS) {
        const message = new RegExp(`/areas/${from} now redirects to /areas/${to},`);

        let area = setAreas([]);
        for (const slug of [from, ` ${from.toUpperCase()} `]) {
            const res = await create(await request('/x', { body: { slug, name: 'New' } }));
            assert.equal(res.status, 409);
            assert.match((await res.json()).error, message);
        }
        const rows = [{ slug: from, name: 'Old' }, { slug: 'ely', name: 'Ely' }];
        const imported = await (await importAreas(await request('/x', { body: { areas: rows } }))).json();
        assert.equal(imported.inserted, 1);
        assert.match(imported.errors[0].error, message);
        assert.equal(area(from), undefined);
        assert.equal(area('ely').is_active, true);

        // Saving the old record, as the edit form does (no is_active), or asking to switch it on.
        area = setAreas([makeArea(from, 0, [], { _id: ID, is_active: false })]);
        for (const body of [{ name: 'Edited' }, { slug: from, is_active: true }]) {
            const res = await save(body);
            assert.equal(res.status, 409);
            assert.match((await res.json()).error, message);
            assert.equal(area(from).is_active, false);
            assert.equal(area(from).name, from);
        }
        assert.equal((await save({ name: 'Edited', is_active: false })).status, 200);
        assert.equal(area(from).name, 'Edited');
        assert.equal(area(from).is_active, false);

        // Giving the slug to another area, even a switched-off one.
        for (const is_active of [true, false]) {
            area = setAreas([makeArea('ely', 0, [], { _id: ID })]);
            assert.equal((await save({ slug: from, is_active })).status, 409);
            assert.equal(area('ely').updated_at, OLD);
        }

        setAreas([makeArea(from, 0, [])]);
        assert.match((await runPublishPipeline(from)).errors[0], message);
    }
});

// Next's real unstable_cache, data cache and page cache, kept in memory only.
// render() acts as one page render, and says how long that page may be kept.
// read() renders the area list. visit() goes through the page cache first.
async function realDataCache() {
    const cjs = async (path) => (await import(`next/dist/${path}`)).default;
    const { workAsyncStorage } = await cjs('server/app-render/work-async-storage.external.js');
    const { workUnitAsyncStorage } = await cjs('server/app-render/work-unit-async-storage.external.js');
    const { IncrementalCache } = await cjs('server/lib/incremental-cache/index.js');
    const { nodeFs } = await cjs('server/lib/node-fs-methods.js');
    const { INFINITE_CACHE } = await cjs('lib/constants.js');
    const { unstable_cache: unstableCache } = await cjs('server/web/spec-extension/unstable-cache.js');
    const { default: ResponseCache, CachedRouteKind } = await cjs('server/response-cache/index.js');
    const { default: RenderResult } = await cjs('server/render-result.js');
    const { RouteKind } = await cjs('server/route-kind.js');
    const { getResponseCacheOwner } = await cjs('server/lib/route-cache-key.js');
    const { getAllActiveSlugs } = await load('lib/areas.js');
    const incrementalCache = new IncrementalCache({
        fs: nodeFs, dev: false, minimalMode: false, flushToDisk: false, serverDistDir: '/no/such/folder/server',
        requestHeaders: {}, maxMemoryCacheSize: 1e6, previewProps: { previewModeId: 'test' },
        prerenderManifest: { version: 4, routes: {}, dynamicRoutes: {}, notFoundRoutes: [], preview: {} },
        // Unique, so nothing is shared with another test.
        fetchCacheKeyPrefix: crypto.randomUUID(),
    });
    globalThis.__realCache = unstableCache;

    const render = async (work, type = 'prerender-legacy') => {
        const page = {
            type, revalidate: INFINITE_CACHE, tags: null, implicitTags: { tags: [] },
            url: { pathname: '/', search: '' },
        };
        const store = { incrementalCache, route: '/test' };
        const output = await workAsyncStorage.run(store, () => workUnitAsyncStorage.run(page, work));
        await Promise.all(Object.values(store.pendingRevalidates ?? {}));
        return { output, keptForever: page.revalidate === INFINITE_CACHE, seconds: page.revalidate, tags: page.tags };
    };
    const read = async () => {
        const { output, ...kept } = await render(getAllActiveSlugs);
        return { slugs: output, ...kept };
    };

    const id = crypto.randomUUID();
    const visit = async (path, work) => {
        const route = getResponseCacheOwner({
            kind: RouteKind.APP_PAGE, page: `${path}/page`, pathname: path, bundlePath: '', filename: '',
        });
        let background;
        const entry = await new ResponseCache({ minimalMode: false, route }).get(`/${id}${path}`, async () => {
            const { output, keptForever, seconds } = await render(work);
            return {
                value: {
                    kind: CachedRouteKind.APP_PAGE, html: RenderResult.fromStatic(output, 'text/html'),
                    // revalidatePath() adds the page's path as a tag.
                    headers: { 'x-next-cache-tags': `_N_T_${path}` }, rscData: Buffer.from(''), status: 200,
                },
                cacheControl: { revalidate: keptForever ? false : seconds, expire: undefined },
            };
        }, { incrementalCache, routeKind: RouteKind.APP_PAGE, waitUntil: (task) => { background = task; } });
        const html = entry.value.html.toUnchunkedString();
        await background;
        return { html, revalidate: entry.cacheControl.revalidate };
    };
    const expire = async (tag) => {
        // Expiry times are whole milliseconds, so they must be clearly later.
        await new Promise((resolve) => setTimeout(resolve, 5));
        await incrementalCache.revalidateTag([tag]);
    };
    return { render, read, visit, expire };
}

// The three other places that show a list of areas on a saved page.
const LIST_PAGES = {
    '/sitemap': async () => renderToStaticMarkup(await (await load('app/sitemap/page.jsx')).default()),
    '/sitemap-html': async () => renderToStaticMarkup((await (await load('app/sitemap-html/page.jsx')).default()).props.content),
    '/areas/[slug]': async () => {
        const section = await import(new URL('components/NearbyAreasSection.jsx', SRC).href);
        return `<main>${renderToStaticMarkup(await section.default({
            currentSlug: 'hidden', currentName: 'Here', nearbyAreasSlugs: ['ely', 'off', 'hidden', 'noindex', 'hull', 'ely'],
        }))}</main>`;
    },
};
const areaLinks = (html) => [...html.matchAll(/href="\/areas\/([^"]+)"/g)].map((m) => m[1]);
const LIST_AREAS = () => [
    makeArea('ely', 0, []), makeArea('off', 1, [], { is_active: false }), makeArea('hidden', 2, [], { noindex: true }),
    makeArea('noindex', 3, [], { noindex: true }), makeArea('hull', 4, []), makeArea('kingston-upon-hull', 5, []),
];
// Each place keeps its own filters.
const LIST_LINKS = {
    '/sitemap': ['ely', 'kingston-upon-hull'],
    '/sitemap-html': ['ely', 'kingston-upon-hull'],
    '/areas/[slug]': ['ely', 'noindex', 'kingston-upon-hull'],
};

// Every way a read can fail.
const READ_FAILURES = {
    find: { collection: () => ({ find: () => { throw new Error('database down'); } }) },
    results: {
        collection: () => ({
            find: () => ({
                sort: () => ({ toArray: () => Promise.reject(new Error('database down')) }),
                toArray: () => Promise.reject(new Error('database down')),
            }),
        }),
    },
};

test('a failed read of the area list is never cached, and the next good read is', async (t) => {
    t.after(() => { delete globalThis.__realCache; });
    t.mock.method(console, 'error', () => {});
    const { read, expire } = await realDataCache();
    const down = () => { globalThis.__db = { collection: () => { throw new Error('database down'); } }; };

    // While the site runs, the page still shows, but is rebuilt after a second.
    down();
    for (let i = 0; i < 2; i++) {
        const { slugs, seconds, tags } = await read();
        assert.deepEqual([slugs, seconds], [[], 1]);
        assert.ok(tags.includes('areas'), 'publishing still refreshes the page');
    }

    // Then the next good read is kept, and so is its page.
    setAreas([makeArea('ely', 0, []), makeArea('hull', 1, [])]);
    assert.deepEqual((await read()).slugs, ['ely']);
    down();
    const cached = await read();
    assert.deepEqual([cached.slugs, cached.keptForever], [['ely'], true]);

    // After a publish, a failed read is not stored either.
    await expire('areas');
    assert.deepEqual((await read()).slugs, []);
    setAreas([makeArea('ely', 0, []), makeArea('soham', 1, [])]);
    const fresh = await read();
    assert.deepEqual([fresh.slugs, fresh.keptForever], [['ely', 'soham'], true]);
});

test('a failed read of the area list stops a build', async (t) => {
    const saved = process.env.NEXT_PHASE;
    t.after(() => {
        delete globalThis.__realCache;
        if (saved === undefined) delete process.env.NEXT_PHASE;
        else process.env.NEXT_PHASE = saved;
    });
    const { PHASE_PRODUCTION_BUILD } = (await import('next/constants.js')).default;
    process.env.NEXT_PHASE = PHASE_PRODUCTION_BUILD;
    const { read } = await realDataCache();

    globalThis.__db = { collection: () => { throw new Error('database down'); } };
    await assert.rejects(read(), /database down/);

    // Next tries a failed page again, and that try must not find an empty list.
    setAreas([makeArea('ely', 0, [])]);
    const { slugs, keptForever } = await read();
    assert.deepEqual([slugs, keptForever], [['ely'], true]);
});

test('a failed read stops a build of each page that lists areas', async (t) => {
    const saved = process.env.NEXT_PHASE;
    t.after(() => {
        delete globalThis.__realCache;
        if (saved === undefined) delete process.env.NEXT_PHASE;
        else process.env.NEXT_PHASE = saved;
    });
    process.env.NEXT_PHASE = (await import('next/constants.js')).default.PHASE_PRODUCTION_BUILD;
    const { render } = await realDataCache();
    for (const [path, work] of Object.entries(LIST_PAGES)) {
        for (const [step, db] of Object.entries(READ_FAILURES)) {
            globalThis.__db = db;
            await assert.rejects(render(work), /database down/, `${path} ${step}`);
        }
        // Next tries again. A good read is built as usual, and kept.
        setAreas(LIST_AREAS());
        const { output, keptForever } = await render(work);
        assert.deepEqual([areaLinks(output), keptForever], [LIST_LINKS[path], true], path);
    }
});

test('while the site runs, a failed read only shows a missing list briefly', async (t) => {
    t.after(() => { delete globalThis.__realCache; });
    const log = t.mock.method(console, 'error', () => {});
    const { render } = await realDataCache();
    for (const [path, work] of Object.entries(LIST_PAGES)) {
        for (const [step, db] of Object.entries(READ_FAILURES)) {
            globalThis.__db = db;
            const before = log.mock.callCount();
            const { output, seconds } = await render(work);
            assert.deepEqual([areaLinks(output), seconds], [[], 1], `${path} ${step}`);
            assert.ok(output.startsWith('<'), 'the rest of the page still shows');
            assert.equal(log.mock.callCount(), before + 1, 'the cause is logged');

            // On a page rendered for every visit, nothing is saved.
            const dynamic = await render(work, 'request');
            assert.deepEqual([areaLinks(dynamic.output), dynamic.keptForever], [[], true]);
        }
        setAreas(LIST_AREAS());
        const { output, keptForever } = await render(work);
        assert.deepEqual([areaLinks(output), keptForever], [LIST_LINKS[path], true], path);
    }
});

test('saved pages survive a failed read, and a missing list repairs itself', async (t) => {
    t.after(() => { delete globalThis.__realCache; });
    t.mock.method(console, 'error', () => {});
    const { visit, expire } = await realDataCache();
    const down = () => { globalThis.__db = READ_FAILURES.results; };
    const pages = Object.entries(LIST_PAGES);
    const visitAll = async () => {
        const seen = {};
        for (const [path, work] of pages) {
            const { html, revalidate } = await visit(path, work);
            seen[path] = [areaLinks(html), revalidate];
        }
        return seen;
    };
    const all = (value) => Object.fromEntries(pages.map(([path]) => [path, value(path)]));
    const good = all((path) => [LIST_LINKS[path], false]);
    const empty = all(() => [[], 1]);
    const wait = () => new Promise((resolve) => setTimeout(resolve, 1100));

    // A good copy has no time limit, so it is still shown while the database is down.
    setAreas(LIST_AREAS());
    assert.deepEqual(await visitAll(), good);
    down();
    assert.deepEqual(await visitAll(), good);
    await wait();
    assert.deepEqual(await visitAll(), good);

    // A publish removes that copy. With the database down, there is nothing
    // else to show, so each page shows without its list instead of an error.
    for (const [path] of pages) await expire(`_N_T_${path}`);
    assert.deepEqual(await visitAll(), empty);
    await wait();
    assert.deepEqual(await visitAll(), empty);

    // Once it works again, the next visit after a second rebuilds the page. That
    // visit still gets the short copy, and the one after gets the full list.
    setAreas(LIST_AREAS());
    await wait();
    assert.deepEqual(await visitAll(), empty);
    assert.deepEqual(await visitAll(), good);
    down();
    assert.deepEqual(await visitAll(), good);
});

test('pages that list areas are saved with no time limit', async () => {
    // readAreaList() is for pages like these. One with a time limit that has a
    // good copy should throw instead, as the XML sitemap does: Next keeps the copy.
    for (const file of ['app/sitemap/page.jsx', 'app/sitemap-html/page.jsx', 'app/areas/[slug]/page.jsx']) {
        const page = await load(file);
        assert.ok([undefined, false].includes(page.revalidate), file);
        assert.ok([undefined, 'auto'].includes(page.dynamic), file);
    }
});
