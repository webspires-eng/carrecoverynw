// Run with: npm test
//
// Cookie choices and visit records. Runs the real browser code with a small
// stand-in for the browser, and the real routes with a fake database.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const fake = (globalThis.__journeys = { rows: new Map(), indexes: [], calls: [] });
fake.NextResponse = (await import('next/server.js')).NextResponse;
const duplicate = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
const collection = {
    createIndex: async (...args) => {
        if (fake.indexFails) throw new Error('index failed');
        fake.indexes.push(args);
    },
    findOne: async ({ _id }) => fake.rows.get(String(_id)) ?? null,
    updateOne: async (filter, update, options) => {
        if (fake.clash) { fake.clash = false; throw duplicate(); }
        await fake.slow;
        const { _id, ...conditions } = filter;
        const row = fake.rows.get(String(_id));
        // Only applies the conditions it's given, like MongoDB.
        const fits = row && Object.entries(conditions).every(([key, want]) => {
            if (key === 'closed') return row.closed !== want.$ne;
            const index = Number(/^events\.(\d+)$/.exec(key)[1]);
            return (row.events?.[index] !== undefined) === want.$exists;
        });
        if (fits) (row.events ??= []).push(update.$push.events);
        else if (options?.upsert && row) throw duplicate();
        else if (options?.upsert) fake.rows.set(String(_id), { ...update.$setOnInsert, events: [update.$push.events] });
    },
    replaceOne: async ({ _id }, doc, { upsert }) => {
        const matchedCount = fake.rows.has(String(_id)) ? 1 : 0;
        if (upsert || matchedCount) fake.rows.set(String(_id), doc);
        return { matchedCount };
    },
};
fake.connect = async () => ({ db: { collection: (name) => { fake.calls.push(name); return collection; } } });

const stubs = {
    '@/lib/areas': 'export const getAllActiveSlugs = async () => globalThis.__journeys.towns;',
    '@/lib/db': 'export const connectToDatabase = () => globalThis.__journeys.connect();',
    'next/server': 'export const NextResponse = globalThis.__journeys.NextResponse;',
};
registerHooks({
    resolve(specifier, context, next) {
        if (stubs[specifier]) {
            return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true };
        }
        if (specifier.startsWith('@/')) {
            return { url: new URL(`../src/${specifier.slice(2)}.js`, import.meta.url).href, shortCircuit: true };
        }
        return next(specifier, context);
    },
});

const consent = await import('../src/lib/consent.js');
const input = await import('../src/lib/journeyInput.js');
const { trackJourney, forgetJourney, sendForgets } = await import('../src/lib/journey.js');
const { EVENTS_MAX, PAGES_MAX } = await import('../src/lib/journeys.js');
const route = await import('../src/app/api/journey/route.js');
const admin = await import('../src/app/api/admin/journeys/route.js');

// ---- helpers ----------------------------------------------------------------
const DAY = 24 * 60 * 60 * 1000;
const realNow = Date.now;
let nextIp = 1;
let sent;
let status;

function storage(blocked = false) {
    const fail = () => { throw new Error('blocked'); };
    const area = {};
    const methods = {
        getItem: (key) => (blocked ? fail() : Object.hasOwn(area, key) ? area[key] : null),
        setItem: (key, value) => { if (blocked) fail(); area[key] = String(value); },
        removeItem: (key) => { if (blocked) fail(); delete area[key]; },
    };
    for (const [name, value] of Object.entries(methods)) Object.defineProperty(area, name, { value, configurable: true });
    return area;
}

function browser({ path = '/', search = '', referrer = '', blocked = false } = {}) {
    globalThis.window = Object.assign(new EventTarget(), {
        localStorage: storage(blocked), sessionStorage: storage(blocked),
        location: { pathname: path, search, hostname: 'www.cartowingnearme.co.uk' },
    });
    globalThis.document = {
        referrer, cookie: '',
        // The real pages that are open, as their own code marks them.
        querySelector: (selector) => (['[data-town="leeds"]', '[data-town="york"]'].includes(selector) ? {} : null),
    };
}

beforeEach(() => {
    Object.assign(fake, { rows: new Map(), clash: false, indexFails: false, calls: [], slow: null, towns: ['leeds', 'york'] });
    Object.assign(process.env, { ADMIN_PASSCODE: '83920417', SESSION_SECRET: 'test-secret' });
    Date.now = realNow;
    sent = [];
    status = 200;
    globalThis.fetch = async (url, options) => {
        assert.equal(url, '/api/journey');
        assert.equal(options.keepalive, true);
        sent.push(JSON.parse(options.body));
        return { ok: status === 200, status };
    };
    console.error = () => {};
    browser();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
async function send(body, { ip = `192.0.2.${nextIp++}`, type = 'application/json' } = {}) {
    const res = await route.POST(new Request('http://local/api/journey', {
        method: 'POST', headers: { 'x-real-ip': ip, 'content-type': type }, body: JSON.stringify(body),
    }));
    return res.status;
}
const event = (id, changes = {}) => ({ id, type: 'page', path: '/areas/leeds', n: 1, source: 'google', ...changes });

// ---- choices ----------------------------------------------------------------
test('nothing is allowed until the visitor chooses, and only what they choose', () => {
    assert.equal(consent.readConsent(), null);
    for (const choice of [null, '', consent.UNKNOWN, undefined]) {
        for (const purpose of consent.PURPOSES) assert.equal(consent.allows(choice, purpose), false, String(choice));
    }
    consent.saveConsent([]);
    assert.equal(consent.readConsent(), '', 'refused, so it does not ask again');
    consent.saveConsent(['journey', 'other']);
    assert.equal(consent.readConsent(), 'journey');
    assert.deepEqual(
        consent.PURPOSES.map((purpose) => consent.allows(consent.readConsent(), purpose)),
        [false, false, true]
    );
});

test('it asks again after 6 months, or if the saved choice cannot be trusted', () => {
    consent.saveConsent(consent.PURPOSES);
    const now = Date.now();
    Date.now = () => now + 179 * DAY;
    assert.equal(consent.readConsent(), 'analytics,recording,journey');
    Date.now = () => now + 181 * DAY;
    assert.equal(consent.readConsent(), null);
    Date.now = () => now - DAY;
    assert.equal(consent.readConsent(), null);
    Date.now = realNow;
    for (const bad of ['', 'x', 'null', '[]', '{"v":1}', `{"v":2,"at":${now},"allowed":["journey"]}`, `{"v":1,"at":${now},"allowed":"journey"}`]) {
        window.localStorage.setItem('crnw-consent', bad);
        assert.equal(consent.readConsent(), null, bad);
    }
});

test('a change is seen in this tab and others', () => {
    let seen = 0;
    const stop = consent.subscribeConsent(() => { seen += 1; });
    consent.saveConsent([]);
    for (const key of ['crnw-consent', null, 'something-else']) {
        window.dispatchEvent(Object.assign(new Event('storage'), { key }));
    }
    assert.equal(seen, 3);
    // Back or Forward restored this page. An ordinary load doesn't count.
    for (const persisted of [true, false]) window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    assert.equal(seen, 4);
    stop();
    consent.saveConsent([]);
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    assert.equal(seen, 4);
});

test('a choice this tab could not save never hides a later refusal in another tab', () => {
    const { setItem } = window.localStorage;
    Object.defineProperty(window.localStorage, 'setItem', { configurable: true, value: () => { throw new Error('full'); } });
    consent.saveConsent(['analytics']);
    assert.equal(consent.readConsent(), 'analytics');
    const stop = consent.subscribeConsent(() => {});
    setItem('crnw-consent', JSON.stringify({ v: 1, at: Date.now(), allowed: [] }));
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'crnw-consent' }));
    assert.equal(consent.readConsent(), '');
    stop();
});

test('refused trackers lose their cookies and storage, and nothing else does', () => {
    const run = (choice) => {
        const written = [];
        Object.defineProperty(document, 'cookie', {
            configurable: true,
            get: () => '_ga=1; _ga_DBJ=2; _gid=3; SL_C_23361dd035530_SID=4; admin_session=5; _gallery=6',
            set: (value) => written.push(value),
        });
        for (const area of [window.localStorage, window.sessionStorage]) {
            for (const key of ['SL_C_23361dd035530_SID', 'SL_L_23361dd035530_SID', 'SMARTLOOK_LS_QUEUED_CHUNKS', 'crnw-consent', 'draft']) {
                area.setItem(key, 'x');
            }
        }
        consent.clearRefused(choice);
        assert.ok(written.every((value) => /max-age=0/.test(value)));
        return { names: [...new Set(written.map((value) => value.split('=')[0]))], written };
    };
    const all = run(null);
    assert.deepEqual(all.names, ['_ga', '_ga_DBJ', '_gid', 'SL_C_23361dd035530_SID']);
    assert.ok(all.written.includes('_ga=; path=/; max-age=0; domain=cartowingnearme.co.uk'));
    assert.deepEqual(Object.keys(window.localStorage), ['crnw-consent', 'draft']);
    assert.deepEqual(Object.keys(window.sessionStorage), ['crnw-consent', 'draft']);
    assert.deepEqual(run('analytics').names, ['SL_C_23361dd035530_SID']);
    assert.deepEqual(run('recording').names, ['_ga', '_ga_DBJ', '_gid']);
    assert.deepEqual(run('analytics,recording').names, []);
});

// ---- recording in the browser -----------------------------------------------
test('nothing is stored or sent unless visit history is allowed', () => {
    for (const allowed of [null, [], ['analytics', 'recording']]) {
        browser();
        if (allowed) consent.saveConsent(allowed);
        assert.equal(trackJourney('page', '/'), false);
        assert.equal(trackJourney('call'), false);
        assert.equal(window.localStorage.getItem('crnw-journey'), null);
    }
    consent.saveConsent(['journey']);
    for (const path of ['/admin', '/admin/bookings', '/signin']) assert.equal(trackJourney('page', path), false);
    assert.equal(sent.length, 0);
});

test('one visit keeps one random ID and its order, without repeated pages', () => {
    consent.saveConsent(['journey']);
    trackJourney('page', '/areas/leeds');
    trackJourney('page', '/areas/leeds');   // a reload
    trackJourney('call', '/areas/leeds');
    trackJourney('page', '/booking');
    trackJourney('booking_start', '/booking');
    trackJourney('page', '/areas/leeds');
    assert.deepEqual(sent.map(({ type, n }) => [type, n]), [
        ['page', 1], ['call', 2], ['page', 3], ['booking_start', 4], ['page', 5],
    ]);
    assert.equal(new Set(sent.map(({ id }) => id)).size, 1);
    assert.match(sent[0].id, /^[0-9a-f]{24}$/);
    assert.deepEqual(Object.keys(sent[0]).sort(), ['id', 'n', 'path', 'source', 'type']);
});

test('a 30-minute gap or 12 hours starts a new visit', () => {
    consent.saveConsent(['journey']);
    const start = Date.now();
    const at = (minutes, type = 'call') => { Date.now = () => start + minutes * 60_000; trackJourney(type, '/'); return sent.at(-1); };
    const first = at(0);
    assert.equal(at(29).id, first.id);
    const second = at(60);
    assert.notEqual(second.id, first.id);
    assert.deepEqual([second.n, second.source], [1, 'direct']);
    for (let minutes = 80; minutes < 60 + 12 * 60; minutes += 20) assert.equal(at(minutes).id, second.id);
    assert.notEqual(at(60 + 12 * 60).id, second.id);
});

const visits = () => Object.keys(window.localStorage).filter((key) => key.startsWith('crnw-visit-'))
    .map((key) => key.slice('crnw-visit-'.length));

test('refusing it deletes every visit this browser made, even if two tabs made one each', async () => {
    consent.saveConsent(['journey']);
    trackJourney('page', '/');
    window.localStorage.removeItem('crnw-journey');   // the other tab hasn't seen it yet
    trackJourney('page', '/booking');
    const now = Date.now();
    Date.now = () => now + 10 * DAY;
    trackJourney('page', '/areas');
    const ids = sent.map(({ id }) => id);
    assert.equal(new Set(ids).size, 3);
    assert.deepEqual(visits().sort(), [...ids].sort());

    sent = [];
    sendForgets();
    assert.equal(sent.length, 0, 'nothing is deleted while it is allowed');
    consent.saveConsent([]);
    forgetJourney();
    await settle();
    assert.deepEqual(sent.map(({ id, forget }) => [id, forget]).sort(), ids.map((id) => [id, true]).sort());
    assert.deepEqual(Object.keys(window.localStorage), ['crnw-consent']);
});

test('with full storage, nothing is sent that could not be deleted later', () => {
    consent.saveConsent(['journey']);
    trackJourney('page', '/');
    const { setItem } = window.localStorage;
    const now = Date.now();
    Date.now = () => now + DAY;
    sent = [];
    // Existing entries can be replaced, but there's no room for new ones.
    Object.defineProperty(window.localStorage, 'setItem', {
        configurable: true,
        value: (key, value) => {
            if (!Object.hasOwn(window.localStorage, key)) throw new Error('full');
            setItem(key, value);
        },
    });
    assert.equal(trackJourney('call', '/'), false);
    assert.equal(sent.length, 0);
    assert.equal(visits().length, 1);
});

test('a choice that could not be saved replaces the old one, which never comes back', () => {
    consent.saveConsent(['journey']);
    Object.defineProperty(window.localStorage, 'setItem', { configurable: true, value: () => { throw new Error('full'); } });
    consent.saveConsent(['recording']);
    assert.equal(consent.readConsent(), 'recording');
    assert.equal(window.localStorage.getItem('crnw-consent'), null, 'a reload asks again');

    // Another tab saves a refusal while this page is in the Back/Forward cache.
    const stop = consent.subscribeConsent(() => {});
    window.localStorage['crnw-consent'] = JSON.stringify({ v: 1, at: Date.now(), allowed: [] });
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    assert.equal(consent.readConsent(), '');
    stop();
});

test('a deletion that failed is still sent after visit history is allowed again', async () => {
    consent.saveConsent(['journey']);
    trackJourney('page', '/');
    const [first] = visits();
    status = 429;
    forgetJourney();
    await settle();
    trackJourney('page', '/');
    assert.equal(visits().length, 2);
    [status, sent] = [200, []];
    sendForgets();
    await settle();
    assert.deepEqual(sent, [{ id: first, forget: true }]);
    assert.equal(visits().length, 1);
});

test('visit records outlast the visit on the server, then are removed, when the server has deleted the visit', () => {
    consent.saveConsent(['journey']);
    trackJourney('page', '/');
    window.localStorage.setItem('crnw-visit-bad', 'x');
    const now = Date.now();
    Date.now = () => now + 30.5 * DAY;
    sendForgets();
    assert.equal(visits().length, 1);
    Date.now = () => now + 31.1 * DAY;
    sendForgets();
    assert.equal(visits().length, 0);
    assert.equal(sent.length, 1, 'only the page view');
});

test('text in a made-up town address is never sent or saved', async () => {
    consent.saveConsent(['journey']);
    trackJourney('page', '/areas/leeds');
    trackJourney('page', '/areas/jane-smith-07700900123');
    trackJourney('call', '/areas/jane-smith-07700900123');
    assert.deepEqual(sent.map(({ path }) => path), ['/areas/leeds', '/other', '/other']);

    const id = input.newJourneyId();
    for (const [n, path] of ['/areas/york', '/areas/jane-smith-07700900123'].entries()) {
        assert.equal(await send(event(id, { n: n + 1, path })), 200);
    }
    fake.towns = [];   // they couldn't be read
    assert.equal(await send(event(id, { n: 3, path: '/areas/york' })), 200);
    assert.deepEqual(fake.rows.get(id).events.map(({ path }) => path), ['/areas/york', '/other', '/other']);
});

test('refusing it later deletes the visit, and tries again if that fails', async () => {
    consent.saveConsent(['journey']);
    trackJourney('page', '/');
    const { id } = sent[0];
    consent.saveConsent([]);
    status = 503;
    forgetJourney();
    await settle();
    assert.deepEqual(sent.at(-1), { id, forget: true });
    assert.equal(window.localStorage.getItem('crnw-journey'), null);
    assert.deepEqual(visits(), [id]);
    assert.equal(trackJourney('call', '/'), false);

    status = 200;
    sendForgets();
    await settle();
    assert.deepEqual(sent.at(-1), { id, forget: true });
    assert.deepEqual(visits(), []);
    const { length } = sent;
    forgetJourney();
    assert.equal(sent.length, length, 'nothing left to delete');
});

test('blocked storage or a failed request never breaks a call or booking', async () => {
    globalThis.fetch = () => { throw new Error('blocked'); };
    consent.saveConsent(['journey']);
    assert.equal(trackJourney('booking_sent', '/booking'), false);
    globalThis.fetch = async () => { throw new Error('offline'); };
    assert.equal(trackJourney('booking_sent', '/booking'), true);
    forgetJourney();
    await settle();

    browser({ blocked: true });
    assert.equal(consent.readConsent(), null);
    consent.saveConsent(['journey']);
    assert.equal(consent.readConsent(), 'journey', 'kept for this page');
    assert.equal(trackJourney('call', '/'), false, 'it could not be deleted after a reload');
    consent.clearRefused('');
    forgetJourney();
    await settle();
    // Clear this page's memory for the tests after this one.
    browser();
    consent.saveConsent([]);
    const store = await import('../src/lib/browserStore.js');
    for (const key of store.storeKeys('crnw-journey').concat(store.storeKeys('crnw-visit-'))) store.storeRemove(key);
});

// ---- what may be kept -------------------------------------------------------
test('only our own page addresses are kept', () => {
    for (const path of ['/', '/areas/leeds', '/areas/king-s-lynn', '/booking/thank-you']) assert.equal(input.cleanPath(path), path);
    assert.equal(input.cleanPath('/areas/leeds/'), '/areas/leeds');
    for (const path of [
        '/areas/jane@example.com', '/areas/Leeds', '/areas/leeds?phone=07700900123', '/areas/a/b', '/areas/-x',
        '/07700900123', '/constructor', `/areas/${'a'.repeat(100)}`, '', null, {}, 5,
    ]) {
        const expected = path === '' ? '/' : '/other';
        assert.equal(input.cleanPath(path), expected, String(path));
    }
    assert.deepEqual(['/', '/areas/milton-keynes', '/other', '/constructor'].map(input.pageName),
        ['Home', 'Milton Keynes', 'Another page', 'Another page']);
});

test('only the kind of source is kept', () => {
    const own = 'www.cartowingnearme.co.uk';
    const cases = [
        ['', '', 'direct'], ['nonsense', '', 'direct'], ['https://cartowingnearme.co.uk/areas', '', 'direct'],
        ['https://www.google.co.uk/search?q=private', '', 'google'], ['https://www.google.com/', '', 'google'],
        ['android-app://com.google.android.googlequicksearchbox/', '', 'google'],
        ['https://www.google.com/', '?gclid=abc', 'google-ads'], ['', '?wbraid=abc', 'google-ads'],
        ['https://www.bing.com/', '', 'bing'], ['https://duckduckgo.com/', '', 'search'],
        ['https://uk.search.yahoo.com/', '', 'search'],
        ['https://l.facebook.com/l.php?u=x', '', 'social'], ['https://t.co/x', '', 'social'],
        ['https://notgoogle.com/', '', 'site'], ['https://google.evil-site.example/', '', 'site'],
        ['https://example.org/jane', '', 'site'],
    ];
    for (const [referrer, search, expected] of cases) {
        assert.equal(input.sourceFrom(referrer, search, own), expected, referrer + search);
    }
});

// ---- saving -----------------------------------------------------------------
test('a saved visit holds only its source, hour and events, and deletes itself', async () => {
    const id = input.newJourneyId();
    assert.equal(await send({ ...event(id), name: 'Jane', phone: '07700900123', ip: '1.2.3.4', started_at: 1 }), 200);
    assert.equal(await send(event(id, { type: 'call', n: 2, path: '/areas/leeds?x=jane', source: 'bing' })), 200);
    const row = fake.rows.get(id);
    assert.deepEqual(Object.keys(row).sort(), ['events', 'source', 'started_at']);
    assert.deepEqual(row.events, [
        { type: 'page', path: '/areas/leeds', n: 1 }, { type: 'call', path: '/other', n: 2 },
    ]);
    assert.equal(row.source, 'google');
    assert.equal(row.started_at.getTime() % (60 * 60 * 1000), 0, 'only the hour');
    assert.deepEqual(fake.indexes[0], [{ started_at: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60, name: 'started_at_ttl' }]);
    assert.ok(fake.calls.every((name) => name === 'customer_journeys'), 'never touches bookings');
});

test('bad requests are refused', async () => {
    const id = input.newJourneyId();
    const bad = [
        { id: 'x' }, { id: { $ne: null } }, { type: 'constructor' }, { type: ['page'] }, { type: undefined },
        { n: 0 }, { n: 1.5 }, { n: '1' }, { n: { $gt: 0 } }, { forget: 'true', type: 'x' },
    ];
    for (const change of bad) assert.equal(await send(event(id, change)), 400, JSON.stringify(change));
    assert.equal(await send(event(id), { type: 'text/plain' }), 415);
    assert.equal(await send(event(id, { extra: 'x'.repeat(2000) })), 413);
    assert.equal(fake.rows.size, 0);
    assert.equal(await send(event(id, { source: '__proto__', path: { $gt: '' } })), 200);
    assert.deepEqual([fake.rows.get(id).source, fake.rows.get(id).events[0].path], ['direct', '/other']);
});

test('a deleted visit cannot come back, even if its event arrives afterwards', async () => {
    const [saved, late] = [input.newJourneyId(), input.newJourneyId()];
    await send(event(saved));
    for (const id of [saved, late]) {
        assert.equal(await send({ id, forget: true }), 200);
        assert.equal(await send(event(id, { type: 'call', n: 2 })), 200);
        assert.deepEqual(Object.keys(fake.rows.get(id)).sort(), ['closed', 'started_at']);
    }
});

test('a deletion never counts as done if the first event could still be saved after it', async () => {
    const ip = '198.51.100.3';
    for (let i = 0; i < 29; i += 1) await send(event(input.newJourneyId()), { ip });
    const id = input.newJourneyId();
    let finish;
    fake.slow = new Promise((resolve) => { finish = resolve; });
    const saving = send(event(id), { ip });   // takes the last new-visit place
    await settle();
    assert.equal(await send({ id, forget: true }, { ip }), 429);
    finish();
    assert.equal(await saving, 200);
    assert.equal(await send({ id, forget: true }, { ip }), 200);
    assert.equal(fake.rows.get(id).closed, true);
});

test('nothing is saved if MongoDB could not be set to delete it', async () => {
    // A new copy of the module, because the index is only made once.
    const fresh = await import('../src/lib/journeys.js?no-index');
    fake.indexFails = true;
    const id = input.newJourneyId();
    await assert.rejects(fresh.addEvent(id, { type: 'page', path: '/', n: 1 }, 'direct'));
    assert.equal(fake.rows.size, 0);
    fake.indexFails = false;
    await fresh.addEvent(id, { type: 'page', path: '/', n: 1 }, 'direct');
    assert.equal(fake.rows.size, 1);
});

test('every public page has a way to change the choice', () => {
    const app = new URL('../src/app/', import.meta.url);
    const pages = readdirSync(app, { recursive: true })
        .filter((file) => /(^|\/)(page|not-found)\.jsx$/.test(file) && !/^(admin|signin)\//.test(file));
    assert.ok(pages.length >= 11 && pages.includes('not-found.jsx'));
    for (const file of pages) {
        assert.match(readFileSync(new URL(file, app), 'utf8'), /<(CookieSettingsButton|Footer|BasicPage)\b/, file);
    }
});

test('two first events at once are both saved', async () => {
    const id = input.newJourneyId();
    fake.clash = true;
    assert.equal(await send(event(id)), 200);
    assert.equal(fake.rows.get(id).events.length, 1);
});

test('a visit has a size limit that leaves room for calls and bookings', async () => {
    const id = input.newJourneyId();
    for (let n = 1; n <= PAGES_MAX + 5; n += 1) await send(event(id, { n }));
    assert.equal(fake.rows.get(id).events.length, PAGES_MAX);
    for (let n = 1; n <= EVENTS_MAX; n += 1) await send(event(id, { n: 1000 + n, type: 'call' }));
    assert.equal(fake.rows.get(id).events.length, EVENTS_MAX);
});

test('new visits and requests are limited, but a saved visit can be deleted', async () => {
    const ip = '198.51.100.1';
    const ids = Array.from({ length: 35 }, input.newJourneyId);
    for (const id of ids) assert.equal(await send(event(id), { ip }), 200);
    assert.equal(fake.rows.size, 30);
    const unknown = input.newJourneyId();
    assert.equal(await send({ id: unknown, forget: true }, { ip }), 429, 'no marker, so the browser must try again');
    assert.equal(fake.rows.has(unknown), false);
    assert.equal(await send({ id: ids[0], forget: true }, { ip }), 200);
    assert.equal(fake.rows.get(ids[0]).closed, true);

    const busy = '198.51.100.2';
    for (let n = 1; n <= 300; n += 1) assert.equal(await send(event(ids[1], { n }), { ip: busy }), 200);
    assert.equal(await send(event(ids[1]), { ip: busy }), 429);
});

test('only a signed-in admin can see journeys', async () => {
    const res = await admin.GET({ url: 'http://local/api/admin/journeys', cookies: { get: () => undefined } });
    assert.equal(res.status, 401);
    assert.deepEqual(fake.calls, []);
});
