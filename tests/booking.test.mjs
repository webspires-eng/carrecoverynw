// Run with: npm test
//
// Runs the real booking, vehicle lookup and mobile routes with a fake database,
// mail server and fetch, so nothing leaves this machine. Waits run 100x faster.
// The booking form runs with a small stand-in for React.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0, ...args) => realSetTimeout(fn, ms / 100, ...args);

// ---- fakes ------------------------------------------------------------------
const get = (doc, path) => path.split('.').reduce((v, key) => v?.[key], doc);
const same = (a, b) => String(a) === String(b);
const matches = (doc, filter) => Object.entries(filter).every(([key, want]) => {
    if (key === '$or') return want.some((part) => matches(doc, part));
    const value = get(doc, key);
    if (want && typeof want === 'object' && Object.keys(want).some((k) => k.startsWith('$'))) {
        return Object.entries(want).every(([op, x]) => ({
            $ne: () => !same(value, x),
            $in: () => x.includes(value),
            $lt: () => value < x,
        })[op]());
    }
    return same(value, want);
});
const apply = (doc, { $set }) => {
    for (const [path, value] of Object.entries($set)) {
        const keys = path.split('.');
        const last = keys.pop();
        keys.reduce((v, key) => (v[key] ??= {}), doc)[last] = value;
    }
};

const fake = (globalThis.__booking = {});
const collection = (name) => {
    const rows = () => (fake.rows[name] ??= []);
    const find = (filter) => rows().find((row) => matches(row, filter));
    return {
        createIndex: async () => {},
        insertOne: async (doc) => {
            const { insertWait } = fake;
            if (insertWait) await insertWait;
            const _id = doc._id ?? new fake.ObjectId();
            if (find({ _id })) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
            rows().push({ ...doc, _id });
            if (fake.loseInsertReply) {
                fake.loseInsertReply = false;
                throw new Error('connection closed');
            }
            return { insertedId: _id };
        },
        findOne: async (filter) => {
            if (fake.findWait) await fake.findWait;
            return find(filter) ?? null;
        },
        updateOne: async (filter, update, { upsert } = {}) => {
            if (fake.updateWait) await fake.updateWait;
            let row = find(filter);
            if (!row && upsert) rows().push(row = { _id: filter._id });
            if (row) apply(row, update);
            return { matchedCount: row ? 1 : 0 };
        },
        findOneAndUpdate: async (filter, update) => {
            const row = find(filter);
            if (row) apply(row, update);
            return row ? structuredClone({ ...row, _id: String(row._id) }) : null;
        },
        replaceOne: async () => ({ matchedCount: 0 }),   // closes drafts; see drafts.test.mjs
        countDocuments: async (filter) => rows().filter((row) => matches(row, filter)).length,
        find: (filter) => {
            const found = rows().filter((row) => matches(row, filter));
            const cursor = { sort: () => cursor, skip: () => cursor, limit: () => cursor, toArray: async () => found };
            return cursor;
        },
        aggregate: () => ({ toArray: async () => rows().map((row) => ({ _id: row.status, count: 1, revenue: 0 })) }),
    };
};
fake.connect = async () => {
    if (fake.dbDown) throw new Error('connect ECONNREFUSED 127.0.0.1:27017');
    return { db: { collection } };
};
fake.transport = (config) => ({
    sendMail: async (message) => {
        fake.attempts.push({ config, message });
        const answer = fake.mail[Math.min(fake.attempts.length, fake.mail.length) - 1];
        const result = typeof answer === 'function' ? await answer() : answer;
        if (result instanceof Error) throw result;
        fake.delivered.push(message);
        return result;
    },
});
fake.after = (task) => { fake.tasks.push(task); };
fake.NextResponse = (await import('next/server.js')).NextResponse;
fake.ObjectId = (await import('mongodb')).ObjectId;

const stubs = {
    '@/lib/db': 'export const connectToDatabase = () => globalThis.__booking.connect(); export default connectToDatabase;',
    'next/server': 'export const after = (t) => globalThis.__booking.after(t); export const NextResponse = globalThis.__booking.NextResponse;',
    nodemailer: 'export default { createTransport: (c) => globalThis.__booking.transport(c) };',
};
const FORM = new URL('../src/app/booking/BookingClient.jsx', import.meta.url).href;
const formStubs = {
    react: 'export const { useState, useRef, useCallback, useEffect } = globalThis.__form.react;',
    'next/link': 'export default "a";',
    'next/navigation': 'export const useRouter = () => ({ push: (url) => globalThis.__form.pushed.push(url) });',
    '@/components/SettingsProvider': 'export const useSettings = () => ({});',
    '@/components/LocationInput': 'export default "input";',
    '@/lib/useBookingDraft': `export const useBookingDraft = (data, getId, getReplaced) => {
        Object.assign(globalThis.__form, { getId, getReplaced });
        return { saveSoon() {}, pause() {}, resume() {} };
    };`,
    '../../styles/sections/booking.css': '',
};
registerHooks({
    load(url, context, next) {
        if (url !== FORM) return next(url, context);
        const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
            compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
            fileName: url,
        });
        return { format: 'module', shortCircuit: true, source: outputText };
    },
    resolve(specifier, context, next) {
        if (context.parentURL === FORM && Object.hasOwn(formStubs, specifier)) {
            return { url: `data:text/javascript,${encodeURIComponent(formStubs[specifier])}`, shortCircuit: true };
        }
        if (stubs[specifier]) {
            return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true };
        }
        if (specifier.startsWith('@/')) {
            return { url: new URL(`../src/${specifier.slice(2)}.js`, import.meta.url).href, shortCircuit: true };
        }
        return next(specifier, context);
    },
});

const input = await import('../src/lib/bookingInput.js');
const { clientIp, isJsonRequest, readJsonObject } = await import('../src/lib/requestGuards.js');
const { isPrivatePath } = await import('../src/lib/privatePaths.js');
const { createSessionToken } = await import('../src/lib/adminSession.js');
const { hashKey } = await import('../src/lib/apiKeys.js');
const { deliverBookingEmail } = await import('../src/lib/bookingAlerts.js');
const { memory } = await import('../src/lib/bookingMemory.js');
const bookings = await import('../src/app/api/bookings/route.js');
const dvla = await import('../src/app/api/dvla/route.js');
const mobile = await import('../src/app/api/mobile/bookings/route.js');
const mobileOne = await import('../src/app/api/mobile/bookings/[id]/route.js');
const mobileVehicle = await import('../src/app/api/mobile/vehicle/[registration]/route.js');

// ---- helpers ----------------------------------------------------------------
const OK = { accepted: ['office@example.test'] };
const fail = (code = 'EAUTH') => Object.assign(new Error('535 bad login for secret-user'), { code });
const GOOD = {
    name: 'Jane Test', phone: '07700 900123', email: '', pickupLocation: 'M6 Junction 7',
    dropoffLocation: 'My garage', serviceType: 'Car Recovery', registrationNumber: 'AB12 CDE',
    vehicleMake: 'Ford', vehicleModel: 'Focus', message: '',
};
let nextIp = 1;

beforeEach(() => {
    Object.assign(fake, {
        rows: {}, tasks: [], attempts: [], delivered: [], mail: [OK], dbDown: false, insertWait: null,
        loseInsertReply: false, findWait: null, updateWait: null,
    });
    forget();
    memory.forgotten -= 1;   // the app started before the test did
    Object.assign(process.env, {
        SMTP_HOST: 'env.invalid', SMTP_FROM: 'from@example.test', BOOKING_EMAIL: 'office@example.test',
        ADMIN_PASSCODE: '83920417', SESSION_SECRET: 'test-secret', DVLA_API_KEY: 'fake',
    });
    delete process.env.SUPABASE_ANON_KEY;
    globalThis.fetch = async () => { throw new Error('unexpected fetch'); };
    console.error = () => {};
    console.log = () => {};
});

function forget() {   // what an app restart loses
    for (const map of [memory.running, memory.known, memory.emails, memory.delivering]) map.clear();
    memory.forgotten = Date.now();
}

/** Like forget(), but with the values the app itself starts with. */
let restarts = 0;
async function restart() {
    const key = Symbol.for('carrecoverynw.bookings');
    const live = globalThis[key];
    delete globalThis[key];
    const { memory: fresh } = await import(`../src/lib/bookingMemory.js?restart=${restarts += 1}`);
    globalThis[key] = live;
    forget();
    memory.forgotten = fresh.forgotten;
}

function request(body, {
    ip = `192.0.2.${nextIp++}`, cookie, key, method = 'POST', url = 'http://local/x', type = 'application/json',
} = {}) {
    const headers = { 'x-real-ip': ip, 'content-type': type, ...(key ? { 'x-api-key': key } : {}) };
    const req = new Request(url, {
        method, headers, ...(method === 'GET' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    Object.defineProperty(req, 'cookies', { value: { get: () => (cookie ? { value: cookie } : undefined) } });
    return req;
}
async function post(body, options) {
    const res = await bookings.POST(request(body, options));
    return { status: res.status, body: await res.json(), headers: res.headers };
}
async function runTasks() {
    while (fake.tasks.length) await Promise.all(fake.tasks.splice(0).map((task) => task()));
}
const pause = (ms) => new Promise((resolve) => realSetTimeout(resolve, ms));
const saved = () => fake.rows.bookings ?? [];
const savedAs = (id) => saved().find((row) => String(row._id) === id);
function gate() {
    let open;
    const promise = new Promise((resolve) => { open = resolve; });
    return { promise, open };
}
const CHANGED = { ...GOOD, pickupLocation: 'M25 Junction 10' };
const pickups = () => fake.delivered.map((mail) => mail.text.match(/Pickup: {2}(.*)/)[1]).sort();

// ---- public bookings --------------------------------------------------------
test('an ordinary booking is saved, emailed once and marked sent', async () => {
    const requestId = input.newRequestId();
    const res = await post({ ...GOOD, requestId });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { success: true, id: requestId, message: 'Booking created successfully' });
    assert.equal(fake.attempts.length, 0, 'the reply does not wait for the email');
    await runTasks();
    assert.equal(fake.delivered.length, 1);
    const [row] = saved();
    assert.equal(String(row._id), requestId);
    assert.deepEqual([row.status, row.source, row.price], ['new', 'website', null]);
    assert.deepEqual([row.emailAlert.status, row.emailAlert.attempts], ['sent', 1]);
});

test('a page opened before the update, which sends no ID, still works', async () => {
    assert.equal((await post(GOOD)).status, 200);
    assert.equal(saved().length, 1);
});

test('the public cannot make manual bookings or set admin-only fields', async () => {
    for (const manual of [true, 'yes', 1]) {
        assert.equal((await post({ ...GOOD, manual, name: 123 })).status, 401);
    }
    assert.equal((await post({ ...GOOD, manual: true }, { cookie: 'v1.9999999999.forged' })).status, 401);
    assert.equal(saved().length, 0);

    await post({
        ...GOOD, status: 'completed', price: 999999, bookingDate: '2099-01-01', created_at: '2099-01-01',
        source: 'manual', emailAlert: { status: 'sent' }, requestHash: 'x', _id: 'x',
    });
    const [row] = saved();
    assert.deepEqual([row.status, row.price, row.source, row.emailAlert.status], ['new', null, 'website', 'pending']);
    assert.ok(row.created_at < new Date('2099-01-01'));
});

test('wrong types, blanks, bad phone numbers, long text and bad IDs are refused', async () => {
    const bad = [
        { name: 123 }, { name: { a: 1 } }, { registrationNumber: 12345 }, { message: ['x'] },
        { name: ' ' }, { name: '​' }, { pickupLocation: ' ' }, { serviceType: '' },
        { phone: ' ' }, { phone: 'abc' }, { phone: '123' },
        { message: 'x'.repeat(2001) }, { pickupLocation: 'x'.repeat(301) },
        { requestId: 'short' }, { requestId: { $ne: null } }, { requestId: 'A'.repeat(24) },
    ];
    for (const change of bad) {
        const res = await post({ ...GOOD, ...change });
        assert.equal(res.status, 400, JSON.stringify(change).slice(0, 60));
        assert.equal(typeof res.body.error, 'string');
    }
    assert.equal(saved().length, 0);
    assert.equal(fake.tasks.length, 0);
});

test('body size is limited with and without a truthful Content-Length', async () => {
    assert.equal((await post({ ...GOOD, message: 'x'.repeat(40_000) })).status, 413);
    assert.equal((await post('{')).status, 400);
    assert.equal((await post('[]')).status, 400);

    let sent = 0;
    const body = new ReadableStream({
        pull(controller) {
            sent += 1024;
            controller.enqueue(new Uint8Array(1024).fill(32));
        },
    });
    const req = new Request('http://local/', { method: 'POST', body, duplex: 'half', headers: { 'content-length': '10' } });
    assert.deepEqual(await readJsonObject(req, 4096), { ok: false, status: 413 });
    assert.ok(sent < 20_000, 'stops reading once the limit is passed');
});

test('limits are per IP, leave room for shared addresses, and skip unknown IPs', async () => {
    const ip = '198.51.100.7';
    for (let i = 0; i < 30; i += 1) assert.equal((await post(GOOD, { ip })).status, 200);
    const blocked = await post(GOOD, { ip });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.equal((await post(GOOD, { ip: '198.51.100.8' })).status, 200);

    const at = (headers) => clientIp(new Request('http://local/', { headers }));
    assert.equal(at({ 'x-real-ip': '192.0.2.1', 'x-forwarded-for': '6.6.6.6' }), '192.0.2.1');
    assert.equal(at({ 'x-forwarded-for': '6.6.6.6, 192.0.2.9' }), '192.0.2.9');
    assert.equal(at({}), null);
    assert.equal(at({ 'x-real-ip': '2001:db8:1:2::5' }), at({ 'x-real-ip': '2001:0db8:1:2:aaaa::9' }));
    assert.notEqual(at({ 'x-real-ip': '2001:db8:1:2::5' }), at({ 'x-real-ip': '2001:db8:1:3::5' }));
});

// ---- alert email ------------------------------------------------------------
test('a failed email is retried and recovers', async () => {
    fake.mail = [fail('ETIMEDOUT'), OK];
    const res = await post({ ...GOOD, requestId: input.newRequestId() });
    assert.equal(res.status, 200);
    await runTasks();
    const [{ emailAlert }] = saved();
    assert.deepEqual([emailAlert.status, emailAlert.attempts, emailAlert.reason], ['sent', 2, null]);
    assert.equal(fake.delivered.length, 1);
    assert.equal(fake.attempts[0].message.messageId, fake.attempts[1].message.messageId);
});

test('when every attempt fails it is saved as failed, without the server error', async () => {
    fake.mail = [fail()];
    const requestId = input.newRequestId();
    await post({ ...GOOD, requestId });
    await runTasks();
    const [{ emailAlert }] = saved();
    assert.deepEqual([emailAlert.status, emailAlert.attempts, emailAlert.reason], ['failed', 3, 'auth']);
    assert.doesNotMatch(JSON.stringify(saved()), /secret-user|\b535\b/);

    // The customer sends it again once mail works: two copies at once, one email.
    fake.mail = [OK];
    await Promise.all([post({ ...GOOD, requestId }), post({ ...GOOD, requestId })]);
    await post({ ...GOOD, requestId });
    await runTasks();
    assert.equal(saved().length, 1);
    assert.equal(fake.delivered.length, 1);
    assert.deepEqual([saved()[0].emailAlert.status, saved()[0].emailAlert.attempts], ['sent', 4]);
});

test('a server that accepts no recipients counts as a failure', async () => {
    fake.mail = [{ accepted: [] }];
    await post(GOOD);
    await runTasks();
    assert.equal(saved()[0].emailAlert.status, 'failed');
});

test('an attempt that hangs is marked unconfirmed, not repeated, then corrected', async () => {
    let finish;
    fake.mail = [() => new Promise((resolve) => { finish = () => resolve(OK); })];
    const requestId = input.newRequestId();
    await post({ ...GOOD, requestId });
    await runTasks();
    assert.equal(saved()[0].emailAlert.status, 'unconfirmed');
    await post({ ...GOOD, requestId });
    await runTasks();
    assert.equal(fake.attempts.length, 1);
    finish();
    await pause(20);
    assert.equal(saved()[0].emailAlert.status, 'sent');
});

// ---- repeats ----------------------------------------------------------------
test('the same ID sent twice at once makes one booking and one email', async () => {
    const requestId = input.newRequestId();
    const results = await Promise.all([1, 2, 3].map(() => post({ ...GOOD, requestId })));
    for (const res of results) assert.equal(res.status, 200);
    assert.equal((await post({ ...GOOD, requestId })).status, 200);
    await runTasks();
    assert.equal((await post({ ...GOOD, requestId })).status, 200);
    await runTasks();
    assert.equal(saved().length, 1);
    assert.equal(fake.attempts.length, 1);
});

test('after a restart, MongoDB alone still stops a second booking or email', async () => {
    const requestId = input.newRequestId();
    await post({ ...GOOD, requestId });
    await runTasks();
    forget();
    const res = await post({ ...GOOD, requestId });
    assert.equal(res.status, 200);
    await runTasks();
    assert.equal(saved().length, 1);
    assert.equal(fake.attempts.length, 1);
});

test('an ID can never change or reveal another booking', async () => {
    const requestId = input.newRequestId();
    await post({ ...GOOD, requestId });
    const before = structuredClone(saved()[0].name + saved()[0].phone);
    const res = await post({ ...GOOD, name: 'Mallory', requestId });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'new-id');
    assert.doesNotMatch(JSON.stringify(res.body), /Jane|07700|M6/);
    assert.equal(saved()[0].name + saved()[0].phone, before);

    // An older booking has no request hash, so nothing can match it.
    const old = new fake.ObjectId();
    saved().push({ _id: old, ...GOOD });
    assert.equal((await post({ ...GOOD, requestId: String(old) })).status, 409);
});

// ---- database outage --------------------------------------------------------
test('database down: the booking is emailed using env settings only', async () => {
    fake.dbDown = true;
    const requestId = input.newRequestId();
    const results = await Promise.all([post({ ...GOOD, requestId }), post({ ...GOOD, requestId })]);
    for (const res of results) assert.deepEqual([res.status, res.body.success], [200, true]);
    assert.equal(fake.attempts.length, 1);
    assert.equal(fake.attempts[0].config.host, 'env.invalid');
    assert.match(fake.delivered[0].subject, /^\[Not saved\]/);
    assert.match(fake.delivered[0].text, /may not be in the admin/);

    // The database comes back and the customer retries: saved, not emailed again.
    fake.dbDown = false;
    assert.equal((await post({ ...GOOD, requestId })).status, 200);
    await runTasks();
    assert.equal(fake.attempts.length, 1);
    assert.equal(saved()[0].emailAlert.status, 'sent');
});

test('database and email both down: a plain failure, and a retry can still work', async () => {
    fake.dbDown = true;
    fake.mail = [fail()];
    const requestId = input.newRequestId();
    const res = await post({ ...GOOD, requestId });
    assert.equal(res.status, 503);
    assert.doesNotMatch(JSON.stringify(res.body), /ECONNREFUSED|535|27017|secret/);

    fake.dbDown = false;
    fake.mail = [OK];
    assert.equal((await post({ ...GOOD, requestId })).status, 200);
    await runTasks();
    assert.equal(fake.delivered.length, 1);
});

test('a save that finishes late does not send a second email', async () => {
    let release;
    fake.insertWait = new Promise((resolve) => { release = resolve; });
    const requestId = input.newRequestId();
    const res = await post({ ...GOOD, requestId });
    assert.deepEqual([res.status, res.body.success], [200, true]);
    assert.equal(fake.attempts.length, 1);
    release();
    await pause(50);
    assert.equal(saved().length, 1);
    assert.equal(saved()[0].emailAlert.status, 'sent');
    assert.equal(fake.attempts.length, 1);
});

// ---- lost replies and changed details ----------------------------------------
test('saved but the reply was lost: a retry sends the alert that never went', async () => {
    const requestId = input.newRequestId();
    fake.loseInsertReply = true;
    fake.mail = [fail('ETIMEDOUT'), OK];
    assert.equal((await post({ ...GOOD, requestId })).status, 503);
    assert.equal(savedAs(requestId).emailAlert.status, 'pending');
    const retries = await Promise.all([post({ ...GOOD, requestId }), post({ ...GOOD, requestId })]);
    for (const res of retries) assert.equal(res.status, 200);
    await post({ ...GOOD, requestId });
    await runTasks();
    await post({ ...GOOD, requestId });
    await runTasks();
    assert.equal(saved().length, 1);
    assert.equal(fake.delivered.length, 1);
    assert.equal(saved()[0].emailAlert.status, 'sent');
});

test('saved, the reply was lost but its fallback email worked: a retry never emails again', async () => {
    for (const forgotten of [false, true]) {
        Object.assign(fake, { rows: {}, attempts: [], delivered: [] });
        const requestId = input.newRequestId();
        fake.loseInsertReply = true;
        assert.equal((await post({ ...GOOD, requestId })).status, 200);
        // Fill memory, so this booking is dropped from it.
        if (forgotten) {
            for (let i = 0; i < 5000; i += 1) memory.known.set(`x${i}`, { hash: 'h', working: 0, at: Date.now() });
        }
        assert.equal((await post({ ...GOOD, requestId })).status, 200);
        await runTasks();
        assert.equal(fake.attempts.length, 1, `forgotten: ${forgotten}`);
        assert.equal(saved()[0].emailAlert.status, forgotten ? 'pending' : 'sent');
        forget();
    }
});

test('two repeats of an alert that has not started share one set of attempts', async () => {
    const requestId = input.newRequestId();
    fake.mail = [fail()];
    await post({ ...GOOD, requestId });
    await post({ ...GOOD, requestId });   // before the first alert starts
    await runTasks();
    assert.equal(fake.attempts.length, 3);
    assert.equal(saved()[0].emailAlert.status, 'failed');
});

test('details changed during or after a slow save need a new ID, and both bookings are right', async () => {
    const requestId = input.newRequestId();
    const save = gate();
    fake.insertWait = save.promise;
    fake.mail = [fail('ETIMEDOUT'), OK];
    assert.equal((await post({ ...GOOD, requestId })).status, 503);
    const refused = await post({ ...CHANGED, requestId });
    assert.deepEqual([refused.status, refused.body.code], [409, 'new-id']);

    fake.insertWait = null;
    const newId = input.newRequestId();
    assert.equal((await post({ ...CHANGED, requestId: newId })).status, 200);   // as the form does
    save.open();
    await pause(20);
    assert.equal((await post({ ...CHANGED, requestId })).status, 409);
    await runTasks();
    await pause(20);
    assert.equal(saved().length, 2);
    assert.deepEqual(pickups(), [GOOD.pickupLocation, CHANGED.pickupLocation].sort());
    for (const [id, details] of [[requestId, GOOD], [newId, CHANGED]]) {
        assert.deepEqual([savedAs(id).pickupLocation, savedAs(id).emailAlert.status], [details.pickupLocation, 'sent']);
    }
});

test('a slow save that ends in an error still needs a new ID for changed details', async () => {
    const requestId = input.newRequestId();
    const save = gate();
    fake.insertWait = save.promise;
    fake.mail = [fail('ETIMEDOUT'), OK];
    assert.equal((await post({ ...GOOD, requestId })).status, 503);
    fake.loseInsertReply = true;
    save.open();
    await pause(20);
    fake.dbDown = true;   // so only the app's memory can tell
    assert.equal((await post({ ...CHANGED, requestId })).status, 409);
    assert.equal(fake.delivered.length, 0);
});

test('an email with changed details never marks the saved ones as sent', async () => {
    // Between two attempts at the saved booking's alert, while saving is slow.
    const first = input.newRequestId();
    fake.mail = [fail(), OK];
    await post({ ...GOOD, requestId: first });
    const alert = runTasks();
    await pause(10);
    assert.equal(savedAs(first).emailAlert.status, 'retrying');
    fake.insertWait = new Promise(() => {});
    assert.equal((await post({ ...CHANGED, requestId: first })).status, 409);
    await alert;
    assert.equal(savedAs(first).emailAlert.status, 'sent');
    assert.deepEqual(pickups(), [GOOD.pickupLocation]);

    // During a slow check of a repeat.
    Object.assign(fake, { attempts: [], delivered: [], mail: [fail()], insertWait: null });
    const second = input.newRequestId();
    await post({ ...GOOD, requestId: second });
    await runTasks();
    const check = gate();
    Object.assign(fake, { mail: [OK], findWait: check.promise });
    assert.equal((await post({ ...GOOD, requestId: second })).status, 503);
    fake.insertWait = new Promise(() => {});
    assert.equal((await post({ ...CHANGED, requestId: second })).status, 409);
    check.open();
    await pause(50);
    assert.equal(savedAs(second).emailAlert.status, 'sent');
    assert.deepEqual(pickups(), [GOOD.pickupLocation]);

    // Even if the two are ever mixed up, one email can't vouch for the other.
    const third = input.newRequestId();
    fake.insertWait = null;
    memory.emails.set(third, { hash: 'other details', sending: Promise.resolve({ ok: true }) });
    saved().push({ _id: new fake.ObjectId(third), emailAlert: { status: 'pending', attempts: 0 } });
    await deliverBookingEmail(third, GOOD);
    assert.equal(savedAs(third).emailAlert.status, 'failed');
});

test('a late "already saved" result still sends the missing alert', async () => {
    const requestId = input.newRequestId();
    fake.loseInsertReply = true;
    fake.mail = [fail(), fail(), OK];
    assert.equal((await post({ ...GOOD, requestId })).status, 503);
    const save = gate();
    fake.insertWait = save.promise;
    assert.equal((await post({ ...GOOD, requestId })).status, 503);
    save.open();
    await pause(50);
    assert.equal(fake.delivered.length, 1);
    assert.equal(saved()[0].emailAlert.status, 'sent');
});

test('after a restart, the saved details keep their ID and nothing is emailed twice', async () => {
    const requestId = input.newRequestId();
    await post({ ...GOOD, requestId });
    await runTasks();
    forget();
    assert.equal((await post({ ...CHANGED, requestId })).status, 409);
    assert.equal((await post({ ...GOOD, requestId })).status, 200, 'changed back: the saved booking, not another');
    assert.equal(saved().length, 1);

    // The changed details went by email while the database was down.
    forget();
    fake.dbDown = true;
    assert.equal((await post({ ...CHANGED, requestId })).status, 200);
    fake.dbDown = false;
    assert.equal((await post({ ...CHANGED, requestId })).status, 200, 'already received, so no new ID');
    await runTasks();
    assert.equal(fake.delivered.length, 2);
});

test('two sets of details under one ID never share a Message-ID, but retries do', async () => {
    const messageIds = () => fake.attempts.map(({ message }) => message.messageId);
    const requestId = input.newRequestId();
    fake.mail = [fail(), fail(), fail(), OK];
    await post({ ...GOOD, requestId });
    await runTasks();
    await restart();
    assert.equal((await post({ ...GOOD, requestId })).status, 200);
    await runTasks();
    assert.equal(fake.delivered.length, 1);
    assert.equal(messageIds().length, 4);
    assert.equal(new Set(messageIds()).size, 1, 'retries, even after a restart');

    await restart();
    fake.dbDown = true;
    assert.equal((await post({ ...CHANGED, requestId })).status, 200);
    assert.equal(fake.delivered.length, 2);
    assert.equal(new Set(messageIds()).size, 2, 'changed details');
    for (const id of messageIds()) assert.match(id, /^<booking-[0-9a-f]{24}-[0-9a-f]{12}@cartowingnearme\.co\.uk>$/);
});

test('after a restart, an alert that may have gone is never sent again, and admin says so', async () => {
    for (const restarted of [true, false]) {
        Object.assign(fake, { rows: {}, attempts: [], delivered: [], mail: restarted ? [OK] : [fail(), OK] });
        const requestId = input.newRequestId();
        // Saved, but the reply was lost, so it was emailed as well.
        fake.loseInsertReply = true;
        assert.equal((await post({ ...GOOD, requestId })).status, restarted ? 200 : 503);
        assert.equal(saved()[0].emailAlert.status, 'pending');
        if (restarted) await restart();
        assert.equal((await post({ ...GOOD, requestId })).status, 200);
        await runTasks();
        assert.equal(fake.delivered.length, 1);
        assert.equal(saved()[0].emailAlert.status, restarted ? 'pending' : 'sent');
        if (!restarted) continue;

        saved()[0].emailAlert.updatedAt = new Date(Date.now() - 6 * 60 * 1000);
        assert.deepEqual(input.bookingForAdmin(saved()[0]).alert, { problem: true, text: 'Not confirmed' });
        const cookie = await createSessionToken();
        const url = 'http://local/api/bookings';
        const { alertProblems } = await (await bookings.GET(request(null, { method: 'GET', url, cookie }))).json();
        assert.deepEqual([alertProblems.total, alertProblems.data[0].id], [1, requestId]);
    }
});

/** Fills what is left of the memory with unsaved work, which is never dropped. */
function fillMemory() {
    for (let i = memory.known.size; i < 5000; i += 1) {
        memory.known.set(`x${i}`, { hash: 'h', working: 1, at: Date.now() });
    }
}

test('saved bookings being emailed never stop new ones, and are still emailed only once', async () => {
    for (const retrying of [false, true]) {
        forget();
        const mail = gate();
        const sent = () => mail.promise.then(() => OK);
        Object.assign(fake, { rows: {}, tasks: [], attempts: [], delivered: [], mail: retrying ? [fail(), sent] : [sent] });
        const requestId = input.newRequestId();
        await post({ ...GOOD, requestId });
        const alert = runTasks();
        // Between two attempts, or during the first.
        for (let i = 0; i < 40 && savedAs(requestId).emailAlert.status !== (retrying ? 'retrying' : 'sending'); i += 1) {
            await pause(1);
        }
        assert.equal(savedAs(requestId).emailAlert.status, retrying ? 'retrying' : 'sending');
        fillMemory();

        // There is still room for another. Only the saved booking is dropped.
        const next = input.newRequestId();
        assert.equal((await post({ ...GOOD, requestId: next })).status, 200);
        fake.tasks = [];
        assert.deepEqual([memory.known.size, memory.known.has(requestId)], [5000, false]);

        // Its details still can't be changed, even with the database down.
        fake.dbDown = true;
        assert.equal((await post({ ...CHANGED, requestId })).status, 409);
        fake.dbDown = false;

        // A repeat shares the email, even if its saved status is out of date.
        savedAs(requestId).emailAlert.status = 'failed';
        assert.equal((await post({ ...GOOD, requestId })).status, 200);
        assert.equal(fake.tasks.length, 1);
        const again = runTasks();
        await pause(80);   // past the 5 second retry
        mail.open();
        await Promise.all([alert, again]);
        assert.equal(fake.attempts.length, retrying ? 2 : 1);
        assert.equal(fake.delivered.length, 1);
        assert.equal(savedAs(requestId).emailAlert.status, 'sent');
        assert.equal(memory.delivering.size, 0);

        // Once it is dropped again, nothing is left of it.
        memory.known.delete(next);
        fillMemory();
        await post({ ...GOOD, requestId: input.newRequestId() });
        assert.deepEqual([memory.known.has(requestId), memory.emails.has(requestId)], [false, false]);
    }
    forget();
});

test('the alerts being sent have a limit too, and admin shows any past it as failed', async () => {
    const requestId = input.newRequestId();
    for (const [map, size] of [[memory.delivering, 5000], [memory.emails, 10000]]) {
        Object.assign(fake, { rows: {}, attempts: [] });
        forget();
        for (let i = 0; i < size; i += 1) map.set(`x${i}`, { hash: 'h', active: true });
        assert.equal((await post({ ...GOOD, requestId })).status, 200, 'the booking is still saved');
        await runTasks();
        assert.equal(fake.attempts.length, 0);
        assert.equal(map.size, size);
        assert.deepEqual(input.bookingForAdmin(savedAs(requestId)).alert, { problem: true, text: 'Failed' });

        map.clear();
        assert.equal((await post({ ...GOOD, requestId })).status, 200);
        await runTasks();
        assert.equal(savedAs(requestId).emailAlert.status, 'sent', 'a repeat sends it once there is room');
    }
});

test('an email that outlasts its alert attempt is remembered after its booking is dropped', async () => {
    const mail = gate();
    fake.mail = [() => mail.promise.then(() => OK)];
    const requestId = input.newRequestId();
    await post({ ...GOOD, requestId });
    await runTasks();   // past the time limit for one attempt
    assert.equal(memory.delivering.size, 0);
    for (let i = 0; i < 5000; i += 1) memory.known.set(`x${i}`, { hash: 'h', working: 0, at: Date.now() });
    await post({ ...GOOD, requestId: input.newRequestId() });
    assert.equal(memory.known.has(requestId), false);

    savedAs(requestId).emailAlert.status = 'failed';
    const sends = () => fake.attempts.filter(({ message }) => message.messageId.includes(requestId)).length;
    assert.equal((await post({ ...GOOD, requestId })).status, 200);
    const tasks = runTasks();
    await pause(5);
    assert.equal(sends(), 1);
    mail.open();
    await tasks;
    await pause(20);
    assert.equal(sends(), 1);
    assert.equal(savedAs(requestId).emailAlert.status, 'sent');
    forget();
});

test('a late save lets go of its booking while its fallback email is still being sent', async () => {
    const [save, mail] = [gate(), gate()];
    fake.insertWait = save.promise;
    fake.mail = [() => mail.promise.then(() => OK)];
    const requestId = input.newRequestId();
    assert.equal((await post({ ...GOOD, requestId })).status, 503);
    fillMemory();
    assert.equal((await post({ ...GOOD, requestId: input.newRequestId() })).status, 503, 'not saved yet');
    assert.equal(memory.known.has(requestId), true);

    // The email ends while its alert is still recording that it has started.
    const record = gate();
    Object.assign(fake, { insertWait: null, updateWait: record.promise });
    save.open();
    await pause(5);
    assert.equal((await post({ ...GOOD, requestId: input.newRequestId() })).status, 200);
    assert.equal(memory.known.has(requestId), false);
    mail.open();
    await pause(5);
    fake.updateWait = null;
    record.open();
    await pause(20);
    assert.equal(fake.attempts.length, 1, 'the fallback email was the only one');
    assert.equal(savedAs(requestId).emailAlert.status, 'sent');
    forget();
});

test('memory has a limit, and never drops unsaved work to make room', async () => {
    const fill = (entry) => {
        forget();
        memory.forgotten = 0;
        for (let i = 0; i < 5000; i += 1) memory.known.set(`x${i}`, { hash: 'h', ...entry });
    };
    fill({ working: 0, at: Date.now() - 1000 });
    memory.known.get('x0').working = 1;
    assert.equal((await post({ ...GOOD, requestId: input.newRequestId() })).status, 200);
    assert.equal(memory.known.size, 5000);
    assert.ok(memory.known.has('x0') && !memory.known.has('x1'));
    assert.ok(memory.forgotten > 0);

    fill({ working: 1, at: Date.now() });
    const full = await post({ ...GOOD, requestId: input.newRequestId() });
    assert.equal(full.status, 503);
    assert.match(full.body.error, /call us/);
    assert.equal(memory.known.size, 5000);

    fill({ working: 1, at: Date.now() - 25 * 60 * 60 * 1000 });   // never finished
    assert.equal((await post({ ...GOOD, requestId: input.newRequestId() })).status, 200);
    assert.equal(memory.known.size, 1);
    forget();
});

// ---- content type -----------------------------------------------------------
test('bookings must be sent as JSON, which other websites cannot do', async () => {
    const ok = ['application/json', 'application/json; charset=utf-8', 'Application/JSON;charset="UTF-8"'];
    const bad = [
        '', 'text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x',
        'application/jsonx', 'application/json-patch+json', 'text/plain; application/json', 'application/json, text/plain',
        'application/json; boundary=x',
    ];
    const cookie = await createSessionToken();
    const ip = '198.51.100.40';
    for (let i = 0; i < 13; i += 1) {   // more than the request limit
        for (const type of bad) {
            assert.equal((await post(GOOD, { type, ip })).status, 415, type);
        }
    }
    assert.equal((await post({ ...GOOD, manual: true }, { type: 'text/plain', cookie })).status, 415);
    assert.equal(saved().length, 0);
    assert.equal(fake.tasks.length, 0);

    for (const type of ok) assert.equal((await post(GOOD, { type, ip })).status, 200, type);
    assert.equal((await post({ ...GOOD, manual: true }, { type: ok[1], cookie })).status, 200);
    assert.equal(saved().length, 4);

    const bare = new Request('http://local/', { method: 'POST', body: new Uint8Array(2) });
    assert.equal(isJsonRequest(bare), false, 'no content type at all');
});

// ---- booking form -----------------------------------------------------------
const form = (globalThis.__form = {});
form.react = {
    useState: (first) => {
        const i = form.next++;
        if (!(i in form.slots)) form.slots[i] = first;
        return [form.slots[i], (to) => { form.slots[i] = typeof to === 'function' ? to(form.slots[i]) : to; }];
    },
    useRef: (current) => (form.slots[form.next++] ??= { current }),
    useCallback: (fn) => fn,
    useEffect: (run, deps) => {
        const i = form.next++;
        if (form.slots[i]?.every((value, n) => value === deps[n])) return;
        form.slots[i] = deps;
        form.effects.push(run);
    },
};
const { default: BookingClient } = await import(FORM);

/** Renders the form. Returns every element, in page order. */
function showForm() {
    Object.assign(form, { next: 0, effects: [] });
    const found = [];
    const walk = (node) => {
        if (Array.isArray(node)) node.forEach(walk);
        else if (node?.props) {
            found.push(node);
            walk(node.props.children);
        }
    };
    walk(BookingClient());
    form.effects.forEach((run) => run());
    return found;
}
const byId = (id) => showForm().find((el) => el.props.id === id);
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('')
    : node?.props ? textOf(node.props.children) : ['string', 'number'].includes(typeof node) ? String(node) : '');
const type = (name, value) => byId(name).props.onChange({ target: { name, value } });
const submitForm = () => showForm().find((el) => el.type === 'form').props.onSubmit({ preventDefault() {} });
const alerts = () => showForm().filter((el) => el.props.role === 'alert').map(textOf);
function openForm() {
    Object.assign(form, { slots: [], pushed: [] });
    globalThis.window = { scrollTo() {} };
    globalThis.document = {
        activeElement: null,
        getElementById: (id) => ({ focus: () => { document.activeElement = { id }; } }),
    };
}
async function fillSteps(...steps) {
    for (const fields of steps) {
        for (const [name, value] of Object.entries(fields)) type(name, value);
        document.activeElement = null;   // the customer presses the button
        await submitForm();
    }
}
const STEP_1 = { phone: '07700 900123', pickupLocation: 'M6', dropoffLocation: 'Home' };
const STEP_2 = { vehicleMake: 'Ford', vehicleModel: 'Focus' };
const STEP_3 = { name: 'Jane', serviceType: 'Car Recovery' };

/** A field's error must be plain text, straight after the field, and linked to it. */
function assertFieldError(field, message) {
    const all = showForm();
    const input = all.find((el) => el.props.id === field);
    const group = all.find((el) => [].concat(el.props.children).includes(input));
    const siblings = [].concat(group.props.children);
    const after = siblings[siblings.indexOf(input) + 1];
    assert.equal(input.props['aria-invalid'], true, field);
    assert.ok(input.props['aria-describedby'].split(' ').includes(`${field}-error`), field);
    assert.equal(after.props.id, `${field}-error`);
    assert.match(textOf(after), message);
}

test('each field shows its own error, until it is fixed', async () => {
    openForm();
    const steps = [
        [STEP_1, { phone: /phone number/, pickupLocation: /pickup/, dropoffLocation: /drop-off/ }],
        [STEP_2, { registrationNumber: /shorten/, vehicleMake: /make/, vehicleModel: /model/ }],
        [STEP_3, { name: /your name/, email: /shorten/, serviceType: /service type/, message: /shorten/ }],
    ];
    globalThis.fetch = async () => Response.json({ success: true });
    for (const [values, errors] of steps) {
        if ('registrationNumber' in errors) type('registrationNumber', 'X'.repeat(16));
        if ('email' in errors) for (const name of ['email', 'message']) type(name, 'x'.repeat(2001));
        assert.equal(byId('booking-errors'), undefined);
        document.activeElement = null;
        await submitForm();
        const fields = Object.keys(errors);
        for (const field of fields) assertFieldError(field, errors[field]);
        assert.equal(document.activeElement.id, fields[0], 'focus goes to the first problem');

        // The box keeps every error and its call link, but isn't announced too.
        assert.match(textOf(byId('booking-errors')), errors[fields[0]]);
        assert.ok(showForm().some((el) => String(el.props.href).startsWith('tel:')));
        assert.deepEqual(alerts(), []);

        for (const [i, field] of fields.entries()) {
            type(field, values[field] ?? '');
            assert.equal(byId(field).props['aria-invalid'], undefined, field);
            assert.equal(byId(`${field}-error`), undefined, field);
            if (fields[i + 1]) assertFieldError(fields[i + 1], errors[fields[i + 1]]);
        }
        assert.equal(byId('booking-errors'), undefined);
        await submitForm();
    }
    assert.deepEqual(form.pushed, ['/booking/thank-you']);
});

test('an error is announced when the customer is already in its field', async () => {
    openForm();
    document.activeElement = { id: 'phone' };   // Enter pressed in the phone field
    await submitForm();
    assert.equal(alerts().length, 1);
    const [said] = alerts();
    type('phone', '07');
    assert.deepEqual(alerts(), [said], 'typing does not announce anything new');
    type('phone', STEP_1.phone);
    assert.deepEqual(alerts(), []);
});

test('server errors show under their field, or are announced in the box', async () => {
    openForm();
    await fillSteps(STEP_1, STEP_2);
    globalThis.fetch = async () => Response.json({ success: false, field: 'phone', error: 'Bad phone.' }, { status: 400 });
    await fillSteps(STEP_3);
    assertFieldError('phone', /^Bad phone\.$/);
    assert.equal(byId('phone').props['aria-describedby'], 'phone-error phone-notice');
    assert.deepEqual(alerts(), []);
    type('pickupLocation', 'M1');
    assertFieldError('phone', /^Bad phone\.$/);
    type('phone', '07700 900124');
    assert.equal(byId('phone-error'), undefined);
    assert.equal(byId('booking-errors'), undefined);

    await fillSteps({}, {});
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    await fillSteps({});
    assert.equal(alerts().length, 1);
    assert.match(alerts()[0], /couldn't confirm.*Call 0788 250 7772/);
    type('name', 'Jane T');
    assert.deepEqual(alerts(), []);
});

test('the form sends JSON, is masked in recordings, and gets a new ID when told to', async () => {
    openForm();
    const root = showForm();
    assert.equal(root.find((el) => el.type === 'form').props['data-sl'], 'mask');
    assert.match(textOf(root), /call or message you about this recovery/);

    await fillSteps(STEP_1, STEP_2);
    const sent = [];
    globalThis.fetch = async (url, options) => {
        sent.push(JSON.parse(options.body).requestId);
        assert.equal(isJsonRequest(new Request('http://local/', options)), true);
        return Response.json(sent.length === 1 ? { success: false, code: 'new-id' } : { success: true });
    };
    await fillSteps(STEP_3);
    assert.equal(sent.length, 2);
    assert.notEqual(sent[0], sent[1]);
    assert.deepEqual(form.pushed, ['/booking/thank-you']);
});

test('the form sends its old IDs with every later try, and to its draft', async () => {
    openForm();
    await fillSteps(STEP_1, STEP_2);
    const sent = [];
    const replies = ['new-id', 'lost', 'failed', 'new-id', 'failed', 'ok'];
    globalThis.fetch = async (url, options) => {
        sent.push(JSON.parse(options.body));
        const reply = replies[sent.length - 1];
        if (reply === 'lost') throw new TypeError('network');
        if (reply === 'new-id') return Response.json({ success: false, code: 'new-id' }, { status: 409 });
        return Response.json({ success: reply === 'ok', error: 'No.' }, { status: reply === 'ok' ? 200 : 503 });
    };
    await fillSteps(STEP_3);
    const [X, Y] = [sent[0].requestId, sent[1].requestId];
    assert.deepEqual([form.getId(), form.getReplaced()], [Y, [X]]);
    await submitForm();
    await submitForm();
    const Z = sent[4].requestId;
    assert.deepEqual([form.getId(), form.getReplaced()], [Z, [X, Y]]);
    await submitForm();
    assert.deepEqual(
        sent.map((body) => [body.requestId, body.replaces]),
        [[X, []], [Y, [X]], [Y, [X]], [Y, [X]], [Z, [X, Y]], [Z, [X, Y]]]
    );
    assert.equal(new Set([X, Y, Z]).size, 3);
    assert.ok(sent.every((body) => body.name === 'Jane'));
    assert.deepEqual(form.pushed, ['/booking/thank-you']);
});

// ---- admin ------------------------------------------------------------------
test('the signed-in admin can make a manual booking with every field', async () => {
    const cookie = await createSessionToken();
    const form = {
        ...GOOD, name: '', email: 'jane@example.test', isRolling: 'no', passengers: '2',
        message: 'x'.repeat(3000), status: 'confirmed', price: '120.50', bookingDate: '2026-01-15', manual: true,
    };
    for (let i = 0; i < 130; i += 1) {
        assert.equal((await post(form, { cookie, ip: '203.0.113.5' })).status, 200, 'admins are not rate limited');
    }
    const [row] = saved();
    assert.deepEqual(
        [row.name, row.status, row.source, row.price, row.isRolling, row.passengers, row.emailAlert],
        [null, 'confirmed', 'manual', 120.5, 'no', 2, undefined]
    );
    assert.equal(row.created_at.toISOString().slice(0, 10), '2026-01-15');
    assert.equal(fake.attempts.length, 0);
    assert.equal((await post({ manual: true, status: 'new' }, { cookie })).status, 200, 'all fields are optional');
    for (const change of [{ status: 'hacked' }, { price: -1 }, { price: 'abc' }, { bookingDate: 'never' }, { name: {} }]) {
        assert.equal((await post({ ...form, ...change }, { cookie })).status, 400, JSON.stringify(change));
    }
});

test('the admin list reports alert problems and hides the request hash', async () => {
    const cookie = await createSessionToken();
    const old = new Date(Date.now() - 10 * 60 * 1000);
    const row = (status, updatedAt, extra = {}) => ({
        _id: new fake.ObjectId(), status: 'new', requestHash: 'h', phone: '07700 900123',
        emailAlert: { status, attempts: 1, updatedAt }, ...extra,
    });
    fake.rows.bookings = [
        row('failed', new Date()), row('unconfirmed', new Date()), row('sending', old),
        row('sending', new Date()), row('sent', old), row('failed', old, { status: 'confirmed' }),
        { _id: new fake.ObjectId(), status: { odd: 1 }, name: null },
    ];
    const url = 'http://local/api/bookings';
    assert.equal((await bookings.GET(request(null, { method: 'GET', url }))).status, 401);
    const body = await (await bookings.GET(request(null, { method: 'GET', url, cookie }))).json();
    assert.equal(body.alertProblems.total, 3);
    assert.equal(body.data.length, 7);
    assert.equal(body.counts.new, 6);
    assert.doesNotMatch(JSON.stringify(body), /requestHash/);
});

test('old records with odd values become safe to show', () => {
    const odd = [null, undefined, 123, 0, true, {}, { a: 1 }, [], ['x'], '', 'text', 'constructor', '__proto__'];
    const fields = [
        ...Object.keys(input.FIELD_LIMITS), 'source', 'passengers', 'status', 'isRolling', 'price',
        'created_at', 'emailAlert', 'id',
    ];
    for (const value of odd) {
        const shown = input.bookingForAdmin(Object.fromEntries(fields.map((field) => [field, value])));
        for (const field of [...Object.keys(input.FIELD_LIMITS), 'id', 'source', 'passengers', 'isRolling', 'created_at']) {
            assert.equal(typeof shown[field], 'string', `${field}: ${JSON.stringify(value)}`);
        }
        assert.ok(input.BOOKING_STATUSES.includes(shown.status));
        assert.ok(shown.price === null || Number.isFinite(shown.price));
        assert.ok(['', 'yes', 'no'].includes(shown.isRolling));
        input.phoneLinks(value);
    }
    assert.equal(input.bookingForAdmin({ name: 123 }).name, '123');
    assert.equal(input.bookingForAdmin({ price: '95' }).price, 95);
    assert.equal(input.describeEmailAlert({ status: 'sending', updatedAt: new Date(0) }).problem, true);
    assert.equal(input.describeEmailAlert({ status: 'sending', updatedAt: new Date() }).problem, false);
});

// ---- phone numbers and email content ----------------------------------------
test('phone numbers: real formats are accepted and turned into working links', () => {
    const good = {
        '07700 900123': '+447700900123', '07700-900-123': '+447700900123', '+44 7700 900123': '+447700900123',
        '+44 (0)7700 900123': '+447700900123', '(+44) 7700 900123': '+447700900123',
        '0044 7700 900123': '+447700900123', '447700900123': '+447700900123', '7700900123': '+447700900123',
        '‪+44 7700 900123‬': '+447700900123',
        '020 7946 0018': '+442079460018', '(0121) 496 0123': '+441214960123', '016977 2345': '+44169772345',
        '0300 123 4567': '+443001234567',
        '+353 85 123 4567': '+353851234567', '00 33 6 12 34 56 78': '+33612345678', '+1 (202) 555-0123': '+12025550123',
    };
    for (const [typed, want] of Object.entries(good)) assert.equal(input.toInternationalPhone(typed), want, typed);
    for (const typed of ['', ' ', 'abc', '123', '0770090012', '077009001234', '+44 123', '+0123456789', '0900 123 4567',
        '07700 900123 x', '+', null, 5, {}]) {
        assert.equal(input.toInternationalPhone(typed), null, String(typed));
    }
    assert.deepEqual(input.phoneLinks('07700 900123'), {
        tel: 'tel:+447700900123', whatsapp: 'https://wa.me/447700900123',
    });
});

test('the email has working links, escaped text, and copes with odd values', async () => {
    const { sendBookingEmail } = await import('../src/lib/email.js');
    await sendBookingEmail({ ...GOOD, message: '<img src=x>' });
    const [{ html, text }] = fake.delivered;
    assert.match(html, /href="tel:\+447700900123"/);
    assert.match(html, /href="https:\/\/wa\.me\/447700900123"/);
    assert.match(text, /https:\/\/wa\.me\/447700900123/);
    assert.ok(!html.includes('<img src=x>'));

    assert.deepEqual(await sendBookingEmail({ name: null, phone: 123, registrationNumber: 12345 }), { ok: true });
    assert.doesNotMatch(fake.delivered[1].html, /href="(tel:|https:\/\/wa\.me)|null/);
});

// ---- vehicle lookup ---------------------------------------------------------
const lookUp = async (registrationNumber, options) => {
    const res = await dvla.POST(request({ registrationNumber }, options));
    return { status: res.status, body: await res.json() };
};

test('vehicle lookup keeps its field names, caches, and times out', async () => {
    const calls = [];
    globalThis.fetch = async (url, options) => {
        calls.push(options);
        return Response.json({ registrationNumber: 'AB12CDE', make: 'FORD', fuelType: 'PETROL', co2Emissions: 120 });
    };
    const first = await lookUp('ab12 cde');
    assert.equal(first.status, 200);
    assert.deepEqual(
        [first.body.data.make, first.body.data.fuelType, first.body.data.co2Emissions],
        ['FORD', 'PETROL', 120]
    );
    await pause(5);
    assert.deepEqual((await lookUp('AB12CDE')).body, first.body);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].signal);
});

test('vehicle lookup tells "not found" from "unavailable", and limits each IP', async () => {
    for (const [upstream, status, code] of [[404, 404, 'not-found'], [429, 503, 'unavailable'], [403, 503, 'unavailable'], [500, 503, 'unavailable']]) {
        globalThis.fetch = async () => Response.json({ secret: 'upstream detail' }, { status: upstream });
        const res = await lookUp('ZZ99ZZZ');
        assert.deepEqual([res.status, res.body.code], [status, code]);
        assert.doesNotMatch(JSON.stringify(res.body), /upstream detail/);
    }
    for (const plate of [123, {}, '', 'WAY TOO LONG PLATE']) assert.equal((await lookUp(plate)).status, 400);
    assert.equal((await lookUp('x'.repeat(2000))).status, 413);

    globalThis.fetch = async () => Response.json({}, { status: 404 });
    const ip = '198.51.100.20';
    for (let i = 0; i < 60; i += 1) assert.equal((await lookUp('ZZ99ZZZ', { ip })).status, 404);
    assert.equal((await lookUp('ZZ99ZZZ', { ip })).status, 429);
});

// ---- mobile app -------------------------------------------------------------
test('mobile API: access checks, create, list, update and vehicle lookup still work', async () => {
    const key = 'k'.repeat(64);
    fake.rows.apiKeys = [{ _id: 'key1', keyHash: hashKey(key), revokedAt: null, scopes: ['read', 'write'] }];
    assert.equal((await mobile.GET(request(null, { method: 'GET' }))).status, 401);
    assert.equal((await mobile.POST(request(GOOD))).status, 401);

    fake.mail = [fail(), OK];
    const res = await mobile.POST(request({
        customer_name: 'Sam', customer_phone: '07700 900123', pickup_location: 'A1', service_name: 'Car Recovery',
        total: 80, is_rolling: 'yes', scheduled_at: '2026-12-01T10:00:00Z',
    }, { key, type: 'text/plain' }));   // the app's content type isn't checked
    const created = await res.json();
    assert.equal(res.status, 201);
    assert.deepEqual(
        [created.customer_name, created.total, created.is_rolling, created.status, created.scheduled_at, created.source],
        ['Sam', 80, 'yes', 'pending', '2026-12-01T10:00:00.000Z', 'mobile-app']
    );
    assert.deepEqual(Object.keys(created).filter((name) => /alert|hash/i.test(name)), []);
    await runTasks();
    assert.deepEqual([saved()[0].emailAlert.status, saved()[0].emailAlert.attempts], ['sent', 2]);

    const list = await (await mobile.GET(request(null, { method: 'GET', key }))).json();
    assert.deepEqual([list.count, list.data[0].id], [1, created.id]);

    const patched = await mobileOne.PATCH(
        request({ status: 'confirmed', notes: 'On way' }, { key, method: 'PATCH' }),
        { params: Promise.resolve({ id: created.id }) }
    );
    const changed = await patched.json();
    assert.deepEqual([patched.status, changed.status, changed.notes], [200, 'confirmed', 'On way']);

    globalThis.fetch = async () => Response.json({ make: 'BMW', co2Emissions: 99 });
    const vehicle = await (await mobileVehicle.GET(
        request(null, { method: 'GET', key }),
        { params: Promise.resolve({ registration: 'AA11AAA' }) }
    )).json();
    assert.deepEqual(Object.keys(vehicle).sort(), [
        'colour', 'engine_capacity', 'fuel_type', 'make', 'model', 'mot_expiry_date', 'mot_status',
        'registration_number', 'tax_due_date', 'tax_status', 'wheelplan', 'year_of_manufacture',
    ]);
});

test('analytics stays off admin and sign-in pages only', () => {
    for (const path of ['/admin', '/admin/bookings', '/signin', '/signin/']) assert.equal(isPrivatePath(path), true, path);
    for (const path of ['/', '/booking', '/areas/administer', '/administration', '/signing', null]) {
        assert.equal(isPrivatePath(path), false, String(path));
    }
});
