// Run with: npm test
//
// adminSession.js imports next/server for adminGuard(); the functions tested
// here only use Web Crypto, so the module loads fine under plain node --test.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The real sign-in route, with fakes for Next's responses and cookies.
globalThis.__next = await import('next/server.js');
const fakes = {
    'next/server': 'export const { NextResponse } = globalThis.__next;',
    'next/headers': 'export const cookies = async () => ({ set: () => {} });',
};
registerHooks({
    resolve(specifier, context, next) {
        const fake = fakes[specifier];
        if (fake) return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
        if (specifier.startsWith('@/')) {
            return next(new URL(`../src/${specifier.slice(2)}.js`, import.meta.url).href, context);
        }
        return next(specifier, context);
    },
});

const mod = await import('../src/lib/adminSession.js');
const {
    passcodeMatches, createSessionToken, verifySessionToken, getAdminSession,
    requireAdmin, adminLoginConfigured, SESSION_MAX_AGE,
} = mod;

const fakeRequest = (cookie) => ({ cookies: { get: (name) => (name === 'admin_session' && cookie !== undefined ? { value: cookie } : undefined) } });

beforeEach(() => {
    process.env.ADMIN_PASSCODE = '83920417';
    process.env.SESSION_SECRET = 'test-secret-0123456789abcdef';
});

test('not configured: no passcode matches and no token verifies', async () => {
    delete process.env.ADMIN_PASSCODE;
    assert.equal(adminLoginConfigured(), false);
    assert.equal(await passcodeMatches(''), false);
    assert.equal(await passcodeMatches('524862'), false);
    assert.equal(await verifySessionToken('v1.9999999999.abc'), false);
    await assert.rejects(() => createSessionToken());
});

test('passcode: right one matches, wrong and empty ones do not', async () => {
    assert.equal(await passcodeMatches('83920417'), true);
    assert.equal(await passcodeMatches('83920418'), false);
    assert.equal(await passcodeMatches('8392041'), false);
    assert.equal(await passcodeMatches(''), false);
    assert.equal(await passcodeMatches(83920417), false);
    assert.equal(await passcodeMatches({ $ne: '' }), false);
});

test('a fresh token verifies', async () => {
    const token = await createSessionToken();
    assert.match(token, /^v1\.\d+\.[0-9a-f]{64}$/);
    assert.equal(await verifySessionToken(token), true);
});

test('the old JSON cookie format is rejected', async () => {
    const old = JSON.stringify({ id: '1', email: 'admin@example.com', name: 'A', role: 'admin' });
    assert.equal(await verifySessionToken(old), false);
    assert.equal(await getAdminSession(fakeRequest(old)), null);
});

test('a tampered expiry or signature is rejected', async () => {
    const [v, exp, sig] = (await createSessionToken()).split('.');
    assert.equal(await verifySessionToken(`${v}.${Number(exp) + 86400}.${sig}`), false);
    const flipped = sig.slice(0, -1) + (sig.at(-1) === '0' ? '1' : '0');
    assert.equal(await verifySessionToken(`${v}.${exp}.${flipped}`), false);
    assert.equal(await verifySessionToken(`v2.${exp}.${sig}`), false);
    assert.equal(await verifySessionToken(''), false);
    assert.equal(await verifySessionToken(undefined), false);
});

test('a token expires after SESSION_MAX_AGE', async () => {
    const issued = Date.now();
    const token = await createSessionToken(issued);
    assert.equal(await verifySessionToken(token, issued + (SESSION_MAX_AGE - 60) * 1000), true);
    assert.equal(await verifySessionToken(token, issued + (SESSION_MAX_AGE + 1) * 1000), false);
});

test('changing the passcode signs everyone out', async () => {
    const token = await createSessionToken();
    process.env.ADMIN_PASSCODE = '11112222';
    assert.equal(await verifySessionToken(token), false);
});

test('changing SESSION_SECRET signs everyone out', async () => {
    const token = await createSessionToken();
    process.env.SESSION_SECRET = 'a-different-secret';
    assert.equal(await verifySessionToken(token), false);
});

test('requireAdmin accepts a valid cookie and refuses others', async () => {
    const ok = await requireAdmin(fakeRequest(await createSessionToken()));
    assert.equal(ok.ok, true);
    assert.equal(ok.user.role, 'admin');
    const missing = await requireAdmin(fakeRequest(undefined));
    assert.deepEqual([missing.ok, missing.status], [false, 401]);
    const forged = await requireAdmin(fakeRequest('{"email":"x"}'));
    assert.equal(forged.ok, false);
});

const { POST: signIn } = await import('../src/app/api/auth/login/route.js');
const WRONG = 'wrong-passcode';
const from = (ip) => ({ 'x-real-ip': ip });
const attempt = async (headers, passcode = WRONG) => (await signIn(new Request('https://example.test/api/auth/login', {
    method: 'POST', headers, body: JSON.stringify({ passcode }),
}))).status;
const attempts = async (count, headers, passcode) => {
    const statuses = [];
    for (let i = 0; i < count; i++) statuses.push(await attempt(headers(i), passcode));
    return statuses;
};
const TEN_THEN_STOP = [...Array(10).fill(401), 429];

// Each test starts days after the last, so the earlier attempts have expired.
let day = 0;
function freshLimits(t) {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + (++day) * 24 * 60 * 60 * 1000 });
    return t.mock.method(console, 'warn', () => {});
}

test('sign-in: ten attempts per IPv4 address, or per IPv6 /64', async (t) => {
    freshLimits(t);
    assert.deepEqual(await attempts(11, () => from('203.0.113.9')), TEN_THEN_STOP);
    assert.equal(await attempt(from('203.0.113.9'), '83920417'), 429, 'even with the right passcode');
    assert.deepEqual(await attempts(11, (i) => from(`2001:db8:1:1::${i + 1}`)), TEN_THEN_STOP);
    assert.equal(await attempt(from('2001:0DB8:0001:0001:ffff:0:0:1')), 429, 'the same /64, written in full');

    assert.equal(await attempt(from('2001:db8:1:2::1')), 401);
    assert.equal(await attempt(from('203.0.113.10'), '83920417'), 200);

    t.mock.timers.tick(15 * 60 * 1000);
    assert.equal(await attempt(from('2001:db8:1:1::1'), '83920417'), 200);
});

test('sign-in: made-up forwarded addresses do not avoid the limit', async (t) => {
    freshLimits(t);
    const headers = (i) => ({ 'x-forwarded-for': `198.51.100.${i}, 203.0.113.20` });
    assert.deepEqual(await attempts(11, headers), TEN_THEN_STOP);
});

test('sign-in: callers with no address share one limit', async (t) => {
    freshLimits(t);
    const unknown = [{}, { 'x-real-ip': ' ' }, { 'x-forwarded-for': '' }, { 'x-forwarded-for': '203.0.113.30,' }];
    assert.deepEqual(await attempts(11, (i) => unknown[i % unknown.length]), TEN_THEN_STOP);
    assert.equal(await attempt(from('203.0.113.31')), 401, 'a known address is not affected');
});

test('sign-in: the overall limit still applies to new addresses', async (t) => {
    freshLimits(t);
    const statuses = await attempts(100, (i) => from(`2001:db8:2:${i.toString(16)}::1`));
    assert.deepEqual(new Set(statuses), new Set([401]));
    assert.equal(await attempt(from('203.0.113.40'), '83920417'), 429);
    t.mock.timers.tick(60 * 60 * 1000);
    assert.equal(await attempt(from('203.0.113.40'), '83920417'), 200);
});

test('sign-in: the log never has the passcode or a full IPv6 address', async (t) => {
    const warn = freshLimits(t);
    await attempt(from('2001:db8:3:1:aaaa:bbbb:cccc:dddd'));
    const logged = warn.mock.calls.flatMap((call) => call.arguments).join(' ');
    assert.match(logged, /Failed admin sign-in/);
    assert.doesNotMatch(logged, new RegExp(`${WRONG}|bbbb`));
});
