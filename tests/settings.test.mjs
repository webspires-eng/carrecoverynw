// Run with: npm test
// Covers the stored settings: what pages and the public get, what admin gets,
// and what happens when a stored value can't be used.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const SRC = new URL('../src/', import.meta.url);

// Load the real settings, route and page sections. The database, Next's cache
// and CSS are fakes.
globalThis.__next = await import('next/server.js');
const fakes = {
    'next/server': 'export const { NextResponse } = globalThis.__next;',
    'next/cache': 'export const revalidatePath = () => {};',
    '@/lib/db': `export const connectToDatabase = async () => {
        if (globalThis.__dbError) throw globalThis.__dbError;
        return { db: globalThis.__db };
    };`,
};

registerHooks({
    resolve(specifier, context, next) {
        const fake = fakes[specifier] ?? (specifier.endsWith('.css') ? 'export {};' : null);
        if (fake) return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
        if (specifier.startsWith('@/')) {
            const found = ['.js', '.jsx', '.ts']
                .map((extension) => new URL(specifier.slice(2) + extension, SRC))
                .find((url) => existsSync(url));
            return next(found.href, context);
        }
        if (specifier === 'next/link') return next('next/link.js', context);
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
process.env.ADMIN_PASSCODE = '83920417';

const load = (path) => import(new URL(path, SRC).href);
const { createSessionToken, SESSION_COOKIE } = await load('lib/adminSession.js');
const { getSettings } = await load('lib/settings.js');
const { GET, PUT } = await load('app/api/settings/route.js');

const DEFAULTS = {
    business_name: 'Car Recovery UK',
    phone: '07882507772',
    whatsapp: '447882507772',
    favicon: '/truckicon.png',
};
const LIVE = { phone: '0788 250 7772', whatsapp: '447882507772' };
const MAIL = {
    smtp_host: 'mail.example.test', smtp_port: '587', smtp_user: 'user-secret',
    smtp_from: 'from@example.test', booking_email: 'alerts@example.test',
};

let rows;
const store = (values) => {
    rows = Object.entries(values).map(([setting_key, setting_value]) => ({ setting_key, setting_value }));
};
const read = async (values) => {
    store(values);
    return getSettings();
};

beforeEach(() => {
    store({});
    globalThis.__dbError = null;
    globalThis.__db = { collection: () => ({ find: () => ({ toArray: async () => rows }), bulkWrite: async () => {} }) };
});

async function call(handler, { admin = false, cookie, body } = {}) {
    const session = admin ? `${SESSION_COOKIE}=${await createSessionToken()}` : cookie;
    const res = await handler(new globalThis.__next.NextRequest('https://example.test/api/settings', {
        method: body === undefined ? 'GET' : 'PUT',
        headers: session ? { cookie: session } : {},
        ...(body === undefined ? {} : { body }),
    }));
    const text = await res.text();
    return { status: res.status, text, data: JSON.parse(text).data };
}

test('public pages use these settings and no others', () => {
    const used = new Set();
    for (const file of readdirSync(SRC, { recursive: true })) {
        if (!/\.(jsx?|tsx?)$/.test(file) || /^(app\/(admin|api)|components\/admin)\//.test(file)) continue;
        const code = readFileSync(new URL(encodeURI(file), SRC), 'utf8');
        for (const [, names] of code.matchAll(
            /const \{([^}]*)\} = (?:settingsProp \|\| )?(?:await getSettings\(\)|useSettings\(\))/g
        )) names.split(',').forEach((name) => used.add(name.split(':')[0].trim()));
        if (file === 'lib/settings.js') continue;
        for (const [, name] of code.matchAll(/\bsettings\??\.(\w+)/g)) used.add(name);
    }
    assert.deepEqual([...used].sort(), Object.keys(DEFAULTS).sort());
});

test('pages and the public API never get a private or unknown setting', async () => {
    const values = {
        ...LIVE, ...MAIL, smtp_pass: 'pass-secret', SMTP_pass: 'pass-secret', future_api_token: 'token-secret',
        email: 'owner@example.test', address: 'Romford', constructor: 'x', __proto__x: 'x',
    };
    const expected = { ...DEFAULTS, ...LIVE };
    assert.deepEqual(await read(values), expected);

    const expired = await createSessionToken(Date.now() - 30 * 24 * 60 * 60 * 1000);
    for (const cookie of [undefined, `${SESSION_COOKIE}=forged`, `${SESSION_COOKIE}=${expired}`]) {
        const { status, data, text } = await call(GET, { cookie });
        assert.equal(status, 200);
        assert.deepEqual(data, expected);
        assert.doesNotMatch(text, /secret|smtp|alerts@|owner@/i);
    }

    // Odd rows don't break it either.
    rows.push({}, { setting_key: 5, setting_value: 'x' }, { setting_key: null }, { setting_key: 'phone' });
    assert.deepEqual((await call(GET)).data, expected);
});

test('admin gets everything the settings screen shows, but never a password', async () => {
    const shown = {
        business_name: 'Name', ...LIVE, email: 'owner@example.test', address: 'Romford', favicon: '/icon.png',
        ...MAIL, smtp_port: 587,
    };
    store({ ...shown, smtp_pass: 'pass-secret', SMTP_pass: 'pass-secret' });
    const { data, text } = await call(GET, { admin: true });
    assert.deepEqual(data, { ...shown, smtp_pass_set: true });
    assert.doesNotMatch(text, /pass-secret/);

    // The fields on the screen itself, so a new one can't be missed here.
    const screen = readFileSync(new URL('app/admin/settings/page.jsx', SRC), 'utf8');
    const [, fields] = screen.match(/useState\(\{([\s\S]*?)\}\)/);
    const names = [...fields.matchAll(/(\w+): ''/g)].map(([, name]) => name);
    assert.deepEqual(names.sort(), [...Object.keys(shown), 'smtp_pass'].sort());

    // An unusable stored value is shown as it is, so it can be put right.
    store({ phone: 'abc' });
    assert.deepEqual((await call(GET, { admin: true })).data, { phone: 'abc', smtp_pass_set: false });
});

test('a failure never shows the database error', async (t) => {
    const log = t.mock.method(console, 'error', () => {});
    globalThis.__dbError = new Error('connect ECONNREFUSED 10.9.8.7:27017');
    for (const [handler, options] of [[GET, {}], [GET, { admin: true }], [PUT, { admin: true, body: '{"phone":"1"}' }]]) {
        const { status, text } = await call(handler, options);
        assert.equal(status, 500);
        assert.match(JSON.parse(text).error, /^Could not (load|save) the settings/);
        assert.doesNotMatch(text, /ECONNREFUSED|10\.9/);
    }
    assert.equal(log.mock.callCount(), 3, 'the server log still has the cause');
    assert.deepEqual(await getSettings(), DEFAULTS);
});

test('saving settings still needs a session', async () => {
    const saved = [];
    globalThis.__db = { collection: () => ({ bulkWrite: async (ops) => saved.push(...ops) }) };
    assert.equal((await call(PUT, { body: '{"phone":"1"}' })).status, 401);
    assert.deepEqual(saved, []);
    assert.equal((await call(PUT, { admin: true, body: '{"phone":" 0788 250 7772 ","smtp_pass":""}' })).status, 200);
    assert.deepEqual(saved.map((op) => op.updateOne.update.$set), [{ setting_key: 'phone', setting_value: LIVE.phone }]);
});

test('every usable stored value is kept exactly as it is', async () => {
    for (const phone of [
        LIVE.phone, '07882507772', ' 0788 250 7772 ', '+44 7882 507772', '0044 7882 507772', '(0788) 250-7772',
        '07882.507.772', '01708 123456', '016977 1234', '0800 123 4567', '+353 1 234 5678',
    ]) assert.equal((await read({ phone })).phone, phone);

    for (const whatsapp of [LIVE.whatsapp, '447700900123', '353871234567']) {
        assert.equal((await read({ whatsapp })).whatsapp, whatsapp);
    }
    for (const value of ['Car Recovery UK', ' Smith & Sons ', '24/7', '★']) {
        assert.equal((await read({ business_name: value })).business_name, value);
    }
    assert.equal((await read({ favicon: 'https://example.test/i.png' })).favicon, 'https://example.test/i.png');
});

test('a value that is not text, or is blank, gets the default', async () => {
    for (const key of Object.keys(DEFAULTS)) {
        for (const value of ['', '   ', '\n\t', ' ', '​', '⁠﻿', null, undefined, 0, 7882507772, true, {}, [], ['x'], new Date()]) {
            assert.deepEqual(await read({ [key]: value }), DEFAULTS, `${key} ${JSON.stringify(value)}`);
        }
    }
});

const BAD_NUMBERS = ['abc', 'call us', '999', '12345', '0788 250', '0788 250 7772 or 999', '07882507772abc',
    '07882507772,07700900123', '0900 123 4567', '+', '+44', '++447882507772', 'javascript:alert(1)'];

test('a stored number that is not a real one gets the default', async () => {
    for (const value of BAD_NUMBERS) {
        assert.deepEqual(await read({ phone: value }), DEFAULTS, value);
        assert.deepEqual(await read({ whatsapp: value }), DEFAULTS, value);
    }
});

test('a real number written in a way that breaks its link is rewritten', async () => {
    for (const phone of [
        '+44 (0)7700 900123', '(+44) 7700 900123', '447700900123', '7700900123', '0044 (0)7700 900123',
        '‪07700 900123‬', '07700‑900‑123', '07700/900123',
    ]) assert.equal((await read({ phone })).phone, '07700900123', phone);

    for (const whatsapp of [
        '07700900123', '+44 7700 900123', ' 447700900123 ', '4407700900123', '00447700900123', '7700900123',
        '447700900123‬',
    ]) assert.equal((await read({ whatsapp })).whatsapp, '447700900123', whatsapp);
});

test('real page sections always show working call and WhatsApp links', async () => {
    const { default: FinalCTA } = await load('components/FinalCTASection.jsx');
    const { default: Footer } = await load('components/Footer.jsx');
    const { buildBusinessSchema } = await load('lib/businessSchema.js');
    const bad = [...BAD_NUMBERS, '', '  ', '​', 5, {}, [], null, '+44 (0)7882 507772'];
    for (const value of [LIVE.phone, ...bad]) {
        const settings = await read({
            phone: value, whatsapp: value, business_name: typeof value === 'string' ? 'Name' : value, favicon: value,
        });
        const html = renderToStaticMarkup(await FinalCTA({})) + renderToStaticMarkup(await Footer({}));
        const links = [...html.matchAll(/href="((?:tel:|https:\/\/wa\.me)[^"]*)"/g)].map((m) => m[1]);
        assert.deepEqual([...new Set(links)].sort(), ['https://wa.me/447882507772', 'tel:07882507772'], String(value));
        assert.equal(buildBusinessSchema(settings).telephone, '+447882507772');
    }
});
