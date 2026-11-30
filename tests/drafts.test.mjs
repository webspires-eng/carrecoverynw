// Run with: npm test
//
// Unfinished bookings. Runs the real routes with a fake database and mail
// server. `fake.hold` pauses a chosen database call, to force each ordering.
// The form's saving hook runs with a small stand-in for React.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0, ...args) => realSetTimeout(fn, ms / 100, ...args);

// ---- fakes ------------------------------------------------------------------
const get = (doc, path) => path.split('.').reduce((v, key) => v?.[key], doc);
const same = (a, b) => (Array.isArray(a) ? a.some((item) => same(item, b))   // like MongoDB
    : (a ?? null) === (b ?? null) || (a != null && b != null && String(a) === String(b)));
const ops = {
    $ne: (v, x) => !same(v, x),
    $in: (v, x) => x.some((y) => same(v, y)),
    $lt: (v, x) => v != null && v < x,
    $lte: (v, x) => v != null && v <= x,
    $gte: (v, x) => v != null && v >= x,
};
const isOps = (want) => want && typeof want === 'object' && Object.keys(want)[0]?.startsWith('$');
const matches = (doc, filter) => Object.entries(filter).every(([key, want]) => (key === '$or'
    ? want.some((part) => matches(doc, part))
    : isOps(want)
        ? Object.entries(want).every(([op, x]) => ops[op](get(doc, key), x))
        : same(get(doc, key), want)));
const set = (doc, fields = {}) => {
    for (const [path, value] of Object.entries(fields)) {
        const keys = path.split('.');
        const last = keys.pop();
        // Like MongoDB, keep a copy, so a later change can't alter the caller's object.
        keys.reduce((v, key) => (v[key] ??= {}), doc)[last] = structuredClone(value);
    }
};
const copy = (doc) => doc && { ...structuredClone({ ...doc, _id: null }), _id: doc._id };

const fake = (globalThis.__drafts = {});
const collection = (name) => {
    const rows = () => (fake.rows[name] ??= []);
    const find = (filter) => rows().find((row) => matches(row, filter));
    // Like MongoDB's unique _id: no second document may use the same one.
    const insert = (doc) => {
        if (find({ _id: doc._id })) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
        rows().push(doc);
    };
    const methods = {
        insertOne: (doc) => {
            const _id = doc._id ?? new fake.ObjectId();
            insert({ ...doc, _id });
            return { insertedId: _id };
        },
        findOne: (filter) => copy(find(filter)) ?? null,
        updateOne: (filter, update, { upsert } = {}) => {
            let row = find(filter);
            const matchedCount = row ? 1 : 0;
            if (!row && upsert) {
                // MongoDB copies only plain values from the filter, not $ conditions.
                row = Object.fromEntries(Object.entries(filter).filter(([, want]) => !isOps(want)));
                set(row, update.$setOnInsert);
                insert(row);
            }
            if (row) {
                set(row, update.$set);
                for (const key of Object.keys(update.$unset ?? {})) delete row[key];
            }
            return { matchedCount };
        },
        updateMany: (filter, update) => {
            const found = rows().filter((row) => matches(row, filter));
            for (const row of found) set(row, update.$set);
            return { matchedCount: found.length };
        },
        replaceOne: (filter, doc, { upsert } = {}) => {
            const row = find(filter);
            if (row) {
                const { _id } = row;
                for (const key of Object.keys(row)) delete row[key];
                Object.assign(row, doc, { _id });
            } else if (upsert) insert({ ...doc, _id: filter._id });
            return { matchedCount: row ? 1 : 0 };
        },
        findOneAndUpdate: (filter, update) => {
            const row = find(filter);
            if (row) set(row, update.$set);
            return copy(row) ?? null;
        },
        deleteMany: (filter) => { fake.rows[name] = rows().filter((row) => !matches(row, filter)); },
        countDocuments: (filter) => rows().filter((row) => matches(row, filter)).length,
    };
    const wrapped = Object.fromEntries(Object.entries(methods).map(([method, run]) => [method, async (...args) => {
        const gate = fake.hold?.(`${name}.${method}`);
        if (gate?.before) await gate.before;
        if (fake.dbDown) throw new Error('connect ECONNREFUSED 127.0.0.1:27017');
        const result = run(...args);
        if (gate?.after) await gate.after;
        return result;
    }]));
    wrapped.find = (filter, options) => {
        fake.finds.push({ name, filter, options });
        if (fake.findFails?.(name)) {
            const cursor = { sort: () => cursor, limit: () => cursor, toArray: async () => { throw new Error('operation exceeded time limit'); } };
            return cursor;
        }
        let found = rows().filter((row) => matches(row, filter)).map(copy);
        const cursor = {
            sort: (by) => {
                const [[key, way]] = Object.entries(by);
                found.sort((a, b) => (a[key] - b[key]) * way);
                return cursor;
            },
            limit: (n) => { found = found.slice(0, n); return cursor; },
            toArray: async () => found,
        };
        return cursor;
    };
    return wrapped;
};
fake.connect = async () => {
    if (fake.dbDown) throw new Error('connect ECONNREFUSED 127.0.0.1:27017');
    return { db: { collection } };
};
fake.transport = () => ({
    sendMail: async (message) => {
        fake.mailed.push(message);
        if (fake.mailWait) await fake.mailWait;
        if (fake.mailFails) throw Object.assign(new Error('535 secret-user'), { code: 'EAUTH' });
        return { accepted: ['office@example.test'] };
    },
});
fake.NextResponse = (await import('next/server.js')).NextResponse;
fake.ObjectId = (await import('mongodb')).ObjectId;

const stubs = {
    '@/lib/db': 'export const connectToDatabase = () => globalThis.__drafts.connect();',
    'next/server': 'export const after = (t) => { globalThis.__drafts.tasks.push(t); }; export const NextResponse = globalThis.__drafts.NextResponse;',
    nodemailer: 'export default { createTransport: () => globalThis.__drafts.transport() };',
};
const HOOK = new URL('../src/lib/useBookingDraft.js', import.meta.url).href;
const reactStub = 'export const { useRef, useCallback, useEffect } = globalThis.__hook.react;';
registerHooks({
    resolve(specifier, context, next) {
        if (specifier === 'react' && context.parentURL === HOOK) {
            return { url: `data:text/javascript,${encodeURIComponent(reactStub)}`, shortCircuit: true };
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
const lib = await import('../src/lib/bookingDrafts.js');
const { memory } = await import('../src/lib/bookingMemory.js');
const { createSessionToken } = await import('../src/lib/adminSession.js');
const draftRoute = await import('../src/app/api/bookings/draft/route.js');
const bookings = await import('../src/app/api/bookings/route.js');
const adminList = await import('../src/app/api/admin/drafts/route.js');
const adminOne = await import('../src/app/api/admin/drafts/[id]/route.js');
const mobile = await import('../src/app/api/mobile/bookings/route.js');

// ---- helpers ----------------------------------------------------------------
const PHONE = '07700 900123';
const BOOKING = { name: 'Jane Test', phone: PHONE, pickupLocation: 'M6 Junction 7', serviceType: 'Car Recovery' };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
let nextIp = 1;

function forget() {   // what an app restart loses
    clearTimeout(memory.sweep.timer);
    Object.assign(memory.sweep, { timer: null, at: 0 });
    for (const map of [
        memory.running, memory.known, memory.emails, memory.delivering, memory.finished, memory.closing,
        memory.alerted,
    ]) map.clear();
    memory.replacing.clear();
    memory.forgotten = Date.now();
}

beforeEach(() => {
    Object.assign(fake, {
        rows: {}, tasks: [], mailed: [], dbDown: false, mailFails: false, mailWait: null, hold: null,
        finds: [], findFails: null,
    });
    Object.assign(process.env, {
        SMTP_HOST: 'env.invalid', SMTP_FROM: 'from@example.test', BOOKING_EMAIL: 'office@example.test',
        ADMIN_PASSCODE: '83920417', SESSION_SECRET: 'test-secret',
    });
    console.error = () => {};
    console.log = () => {};
    forget();
});

function request(body, { ip = `192.0.2.${nextIp++}`, cookie, method = 'POST', type = 'application/json' } = {}) {
    const req = new Request('http://local/x', {
        method, headers: { 'x-real-ip': ip, 'content-type': type }, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    Object.defineProperty(req, 'cookies', { value: { get: () => (cookie ? { value: cookie } : undefined) } });
    return req;
}
async function saveDraft(requestId, seq, fields = {}, options) {
    const res = await draftRoute.POST(request({ phone: PHONE, ...fields, requestId, seq }, options));
    return { status: res.status, body: await res.json() };
}
const book = async (requestId, fields = {}) =>
    (await bookings.POST(request({ ...BOOKING, ...fields, requestId }))).status;
const settle = (ms = 20) => new Promise((resolve) => realSetTimeout(resolve, ms));
const stored = (id) => (fake.rows.booking_drafts ?? []).find((row) => String(row._id) === id);
const age = (id, ms) => { stored(id).updated_at = new Date(Date.now() - ms); };
async function asAdmin(handler, id, method) {
    const cookie = await createSessionToken();
    const res = await handler(request(null, { cookie, method }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() };
}
const list = async () => (await asAdmin(adminList.GET, null, 'GET')).body;
const unfinishedMail = () => fake.mailed.filter((m) => m.subject.startsWith('Unfinished booking'));
function gate() {
    let open;
    const promise = new Promise((resolve) => { open = resolve; });
    return { promise, open };
}
// Only a random ID, the flags and a time: no personal data.
function assertMarker(id) {
    const { deleted, ...marker } = stored(id);
    assert.ok(deleted === undefined || deleted === true);
    assert.deepEqual(Object.keys(marker).sort(), ['_id', 'closed', 'updated_at']);
}

// ---- saving -----------------------------------------------------------------
test('a customer who leaves at any step has only their filled-in fields saved', async () => {
    const id = input.newRequestId();
    const form = { name: '', phone: PHONE, email: '', pickupLocation: 'M6', dropoffLocation: '', vehicleMake: '' };
    assert.deepEqual((await saveDraft(id, 1, input.pickDraft(form))).body, { success: true });
    assert.deepEqual(
        Object.keys(stored(id)).sort(),
        ['_id', 'alert', 'created_at', 'phone', 'pickupLocation', 'seq', 'updated_at']
    );

    await saveDraft(id, 2, { pickupLocation: 'M6', vehicleMake: 'Ford' });
    await saveDraft(id, 3, { pickupLocation: 'M6', name: 'Jane' });
    assert.equal(stored(id).name, 'Jane');
    assert.ok(!('vehicleMake' in stored(id)), 'a field the customer cleared is removed');
    assert.equal(fake.rows.booking_drafts.length, 1);
});

test('only known fields are kept, never admin fields, IP or browser details', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1, {
        status: 'completed', price: 5, source: 'manual', closed: true, contacted_at: '2020-01-01', ip: '1.2.3.4',
        userAgent: 'x', alert: { status: 'sent' }, created_at: '2099-01-01', manual: true,
    });
    const row = stored(id);
    assert.deepEqual(Object.keys(row).sort(), ['_id', 'alert', 'created_at', 'phone', 'seq', 'updated_at']);
    assert.deepEqual(row.alert, { status: 'waiting' });
    assert.ok(row.created_at < new Date('2099-01-01'));
});

test('nothing is saved without a valid phone number, or with bad input', async () => {
    assert.equal(input.pickDraft({ phone: '0770', name: 'Jane' }), null);
    assert.equal(input.pickDraft({ phone: '', name: 'Jane' }), null);
    assert.deepEqual(input.pickDraft({ phone: PHONE, message: 'x'.repeat(2001), name: ' ' }), { phone: PHONE });

    const id = input.newRequestId();
    const bad = [
        { phone: '' }, { phone: 'abc' }, { phone: 7700900123 }, { name: {} }, { name: 5 },
        { message: 'x'.repeat(2001) }, { seq: 0 }, { seq: '2' }, { seq: 1.5 }, { seq: { $gt: 0 } },
        { requestId: 'x' }, { requestId: { $ne: null } },
    ];
    for (const change of bad) {
        const res = await draftRoute.POST(request({ phone: PHONE, requestId: id, seq: 1, ...change }));
        assert.equal(res.status, 400, JSON.stringify(change).slice(0, 50));
    }
    assert.equal((await saveDraft(id, 1, { message: 'x'.repeat(40_000) })).status, 413);
    assert.equal((fake.rows.booking_drafts ?? []).length, 0);
});

test('an out-of-order save never replaces newer details', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 5, { name: 'New' });
    assert.deepEqual((await saveDraft(id, 4, { name: 'Old' })).body, { success: true });
    await saveDraft(id, 5, { name: 'Same' });
    assert.equal(stored(id).name, 'New');

    const other = input.newRequestId();
    await Promise.all([3, 1, 2].map((seq) => saveDraft(other, seq, { name: `v${seq}` })));
    assert.equal(stored(other).name, 'v3');
});

test('two first saves at the same moment keep the newer details', async () => {
    const id = input.newRequestId();
    let clashes = 0;
    // The older save is added after the newer one has looked for a draft, so
    // the newer one fails with a duplicate key, as it would in MongoDB.
    fake.hold = (call) => {
        if (call !== 'booking_drafts.updateOne' || clashes) return null;
        clashes += 1;
        (fake.rows.booking_drafts ??= []).push({ _id: new fake.ObjectId(id), seq: 1, phone: '07700900123', name: 'Old' });
        return { before: Promise.reject(Object.assign(new Error('E11000 duplicate key'), { code: 11000 })) };
    };
    assert.deepEqual((await saveDraft(id, 2, { name: 'New' })).body, { success: true });
    assert.equal(clashes, 1);
    assert.equal(stored(id).name, 'New');
    assert.equal(stored(id).seq, 2);
});

test('a draft cannot be read back with its ID, and replies give nothing away', async () => {
    assert.deepEqual(Object.keys(draftRoute).sort(), ['POST']);
    const open = input.newRequestId();
    const booked = input.newRequestId();
    await saveDraft(open, 1);
    await book(booked);
    await settle();
    for (const id of [open, booked, input.newRequestId()]) {
        assert.deepEqual(await saveDraft(id, 1), { status: 200, body: { success: true } });
    }
});

test('a failed draft save cannot stop the booking', async () => {
    const id = input.newRequestId();
    fake.dbDown = true;
    const failed = await saveDraft(id, 1);
    assert.deepEqual(failed, { status: 503, body: { success: false } });
    fake.dbDown = false;
    assert.equal(await book(id), 200);
    assert.equal(fake.rows.bookings.length, 1);
});

test('spam limits are per IP and never use up the booking limit', async () => {
    const ip = '198.51.100.30';
    const ids = Array.from({ length: 31 }, () => input.newRequestId());
    for (const id of ids.slice(0, 30)) assert.equal((await saveDraft(id, 1, {}, { ip })).status, 200);
    assert.equal((await saveDraft(ids[30], 1, {}, { ip })).status, 429);
    assert.equal((await saveDraft(ids[0], 2, {}, { ip })).status, 200, 'forms already started can still save');
    assert.equal((await saveDraft(input.newRequestId(), 1, {}, { ip: '198.51.100.31' })).status, 200);
    const res = await bookings.POST(request({ ...BOOKING, requestId: ids[30] }, { ip }));
    assert.equal(res.status, 200, 'bookings have their own limit');
});

test('drafts must be sent as JSON, and other types use up no limits', async () => {
    const id = input.newRequestId();
    const ip = '198.51.100.32';
    const bad = ['', 'text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'application/json, text/plain'];
    for (let i = 0; i < 121; i += 1) {   // more than the save limit
        for (const type of bad) {
            assert.deepEqual(await saveDraft(id, 1, {}, { ip, type }), { status: 415, body: { success: false } });
        }
    }
    assert.equal(stored(id), undefined);
    for (const [i, type] of ['application/json', 'application/json; charset=utf-8'].entries()) {
        assert.equal((await saveDraft(id, i + 1, {}, { ip, type })).status, 200);
        assert.equal(stored(id).seq, i + 1);
    }
});

// ---- drafts and bookings ----------------------------------------------------
test('a finished booking removes its draft, and later saves are ignored', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1, { name: 'Jane' });
    assert.equal(await book(id), 200);
    await settle();
    assertMarker(id);
    await saveDraft(id, 99, { name: 'Late' });
    forget();
    await saveDraft(id, 100, { name: 'Late, after a restart' });
    assertMarker(id);
    assert.equal((await list()).total, 0);
});

test('a save for an ID that already has a booking is ignored, even without a marker', async () => {
    const id = input.newRequestId();
    await book(id);
    await settle();
    forget();
    fake.rows.booking_drafts = [];   // as if the app stopped before closing it
    await saveDraft(id, 1, { name: 'Late' });
    assertMarker(id);
});

test('the booking lands while the draft is between its check and its save', async () => {
    for (const restarted of [false, true]) {
        const id = input.newRequestId();
        const wait = gate();
        let held = false;
        fake.hold = (call) => {
            if (call !== 'booking_drafts.updateOne' || held) return null;
            held = true;
            return { before: wait.promise };
        };
        const saving = saveDraft(id, 1, { name: 'Jane' });
        await settle(5);
        assert.equal(held, true);
        assert.equal(await book(id), 200);
        await settle();
        if (restarted) {   // the marker and memory are both lost
            forget();
            fake.rows.booking_drafts = [];
        }
        wait.open();
        await saving;
        assertMarker(id);
    }
});

test('the draft is saved while the booking is between saving and closing it', async () => {
    const id = input.newRequestId();
    const wait = gate();
    let held = false;
    fake.hold = (call) => {
        if (call !== 'booking_drafts.replaceOne' || held) return null;
        held = true;
        return { before: wait.promise };
    };
    assert.equal(await book(id), 200, 'the booking does not wait for its draft');
    forget();
    await saveDraft(id, 1, { name: 'Jane' });
    wait.open();
    await settle();
    assertMarker(id);
});

test('a draft and a booking sent together never leave a draft behind', async () => {
    for (let i = 0; i < 40; i += 1) {
        const id = input.newRequestId();
        const jobs = [() => saveDraft(id, 1), () => book(id), () => saveDraft(id, 2)];
        if (i % 2) jobs.reverse();
        await Promise.all(jobs.map((job) => job()));
        await settle(3);
        assertMarker(id);
    }
});

test('a booking sent only by fallback email gets no unfinished alert', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    fake.dbDown = true;
    assert.equal(await book(id), 200);
    assert.match(fake.mailed[0].subject, /^\[Not saved\]/);
    fake.dbDown = false;
    assert.equal((await list()).total, 0);
    await lib.sweepDrafts();
    assert.equal(unfinishedMail().length, 0);
    await settle(150);   // the database is back, so the retry closes it
    assertMarker(id);
});

test('a booking that fails completely keeps its draft', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    fake.dbDown = true;
    fake.mailFails = true;
    assert.equal(await book(id), 503);
    fake.dbDown = false;
    assert.equal((await list()).total, 1);
});

test('drafts never appear as bookings, in revenue or in the mobile API', async () => {
    await saveDraft(input.newRequestId(), 1);
    assert.equal((fake.rows.bookings ?? []).length, 0);
    assert.equal((await mobile.GET(request(null, { method: 'GET' }))).status, 401);
    assert.deepEqual(Object.keys(fake.rows).filter((name) => fake.rows[name].length), ['booking_drafts']);
});

// ---- a new ID for the same form -----------------------------------------------
// The first try saves and emails nothing. A detail is then changed, so the form
// is told to use a new ID.
const NEW_PHONE = '07700 900999';
async function failThenChange(change = { pickupLocation: 'M6 Junction 8' }) {
    const [X, Y] = [input.newRequestId(), input.newRequestId()];
    await saveDraft(X, 1, { name: 'Jane' });
    Object.assign(fake, { dbDown: true, mailFails: true });
    assert.equal(await book(X), 503);
    assert.equal(await book(X, change), 409);
    Object.assign(fake, { dbDown: false, mailFails: false });
    return { X, Y, change };
}

test('booking with a new ID closes the old draft, even if the phone number was corrected', async () => {
    for (const change of [{ pickupLocation: 'M6 Junction 8' }, { phone: NEW_PHONE }]) {
        for (const how of ['saved', 'emailed', 'saved late', 'already saved']) {
            forget();
            Object.assign(fake, { rows: {}, mailed: [], hold: null, tasks: [] });
            const { X, Y } = await failThenChange(change);
            const name = `${JSON.stringify(change)} ${how}`;
            const fields = { ...change, replaces: [X] };
            assert.equal(stored(X).closed, undefined, name);

            if (how === 'emailed') fake.dbDown = true;
            if (how === 'already saved') {   // the save worked, but not its reply or the email
                fake.mailFails = true;
                fake.hold = (call) => (call === 'bookings.insertOne' ? { after: Promise.reject(new Error('network')) } : null);
                assert.equal(await book(Y, fields), 503);
                assert.equal(stored(X).closed, undefined, 'a failed try closes nothing');
                Object.assign(fake, { hold: null, mailFails: false });
            }
            const save = gate();
            if (how === 'saved late') {
                fake.mailFails = true;
                fake.hold = (call) => (call === 'bookings.insertOne' ? { before: save.promise } : null);
                assert.equal(await book(Y, fields), 503);
                assert.equal(stored(X).closed, undefined, 'a failed try closes nothing');
                save.open();
            } else {
                assert.equal(await book(Y, fields), 200, name);
            }
            Object.assign(fake, { dbDown: false });
            assert.equal((await list()).total, 0, name);
            await settle(150);
            Object.assign(fake, { hold: null, mailFails: false });
            assertMarker(X);
            assertMarker(Y);

            await saveDraft(X, 50, { name: 'Late' });
            forget();   // a restart
            await saveDraft(X, 51, { name: 'Late, after a restart' });
            assertMarker(X);
            await lib.sweepDrafts();
            assert.equal((await list()).total, 0, name);
            assert.equal(unfinishedMail().length, 0, name);
            assert.equal((fake.rows.bookings ?? []).length, how === 'emailed' ? 0 : 1, name);
        }
    }
});

test('if the new try fails too, the old draft stays until the new one is saved', async () => {
    const { X, Y } = await failThenChange({ phone: NEW_PHONE });
    const retry = { phone: NEW_PHONE, replaces: [X] };
    Object.assign(fake, { dbDown: true, mailFails: true });
    assert.equal(await book(Y, retry), 503);
    assert.equal((await saveDraft(Y, 2, retry)).status, 503);
    fake.dbDown = false;
    assert.deepEqual((await list()).data.map((row) => row.id), [X], 'still listed');

    const wait = gate();
    fake.hold = (call) => (call === 'booking_drafts.updateOne' ? { before: wait.promise } : null);
    const saving = saveDraft(Y, 3, retry);
    await settle();
    assert.equal(stored(X).closed, undefined, 'not closed before the new one is saved');
    wait.open();
    assert.deepEqual(await saving, { status: 200, body: { success: true } });
    await settle();
    assertMarker(X);
    assert.deepEqual((await list()).data.map((row) => [row.id, row.phone]), [[Y, NEW_PHONE]]);

    // The same again, with a third ID. This time Y was never closed by its form.
    fake.hold = null;
    const Z = input.newRequestId();
    fake.dbDown = true;
    assert.equal(await book(Y, { ...retry, name: 'Jane T' }), 409);
    assert.equal(await book(Z, { ...retry, replaces: [X, Y] }), 503);
    Object.assign(fake, { dbDown: false, mailFails: false });
    await saveDraft(Z, 4, { ...retry, replaces: [X, Y] });
    await settle();
    await saveDraft(X, 50);
    await saveDraft(Y, 50);
    assertMarker(X);
    assertMarker(Y);
    assert.equal((await list()).total, 1);

    fake.mailed = [];
    age(Z, 11 * MINUTE);
    await Promise.all([lib.sweepDrafts(), lib.sweepDrafts()]);
    assert.equal(unfinishedMail().length, 1);
    assert.match(unfinishedMail()[0].text, /07700 900999/);

    assert.equal(await book(Z, { ...retry, replaces: [X, Y] }), 200);
    await settle();
    for (const id of [X, Y, Z]) assertMarker(id);
});

test('if several new IDs fail before any draft is saved, the first draft is still closed', async () => {
    for (const how of ['booking', 'draft']) {
        const X = input.newRequestId();
        await saveDraft(X, 1);
        Object.assign(fake, { dbDown: true, mailFails: true });
        const ids = [X];
        for (let i = 0; i < 4; i += 1) {
            assert.equal(await book(ids.at(-1), { name: `v${i}`, replaces: ids.slice(0, -1) }), 503);
            assert.equal(await book(ids.at(-1), { name: `v${i + 1}`, replaces: ids.slice(0, -1) }), 409);
            ids.push(input.newRequestId());
        }
        Object.assign(fake, { dbDown: false, mailFails: false });
        const replaces = ids.slice(0, -1);
        if (how === 'booking') assert.equal(await book(ids.at(-1), { replaces }), 200);
        else await saveDraft(ids.at(-1), 2, { replaces });
        await settle();
        for (const id of replaces) assertMarker(id);
        assert.equal((await list()).total, how === 'booking' ? 0 : 1);
    }
});

test('the new draft carries on from the old one, so one form gets at most one alert', async () => {
    for (const status of ['sent', 'failed', 'skipped', 'contacted']) {
        forget();
        Object.assign(fake, { rows: {}, mailed: [] });
        const { X, Y, change } = await failThenChange();
        const started = new Date(Date.now() - 20 * MINUTE);
        stored(X).created_at = started;
        if (status === 'contacted') await asAdmin(adminOne.PATCH, X, 'PATCH');
        else stored(X).alert = { status, attempts: 1 };
        await saveDraft(Y, 2, { ...change, replaces: [X] });
        await settle();
        assertMarker(X);
        assert.equal(Number(stored(Y).created_at), Number(started));
        if (status === 'contacted') assert.ok(stored(Y).contacted_at);
        else assert.equal(stored(Y).alert.status, status);
        age(Y, 11 * MINUTE);
        await lib.sweepDrafts();
        assert.equal(unfinishedMail().length, 0, status);
    }
});

test('an alert being sent for the old draft as the new one is saved is still the only one', async () => {
    // Where the old draft's alert is when the new draft is saved.
    const stages = {
        'before its checks': 'booking_drafts.findOneAndUpdate',
        'in its last check': 'bookings.findOne',
        'being sent': null,
    };
    for (const [name, call] of Object.entries(stages)) {
        forget();
        Object.assign(fake, { rows: {}, mailed: [], hold: null, mailWait: null });
        const { X, Y, change } = await failThenChange();
        fake.mailed = [];
        age(X, 11 * MINUTE);
        const wait = gate();
        let held = false;
        if (call) {
            fake.hold = (made) => {
                if (made !== call || held) return null;
                held = true;
                return { after: wait.promise };
            };
        } else fake.mailWait = wait.promise;
        const sweep = lib.sweepDrafts();
        await settle(5);
        assert.equal(stored(X).alert.status, 'sending', name);
        await saveDraft(Y, 2, { ...change, replaces: [X] });
        await settle();
        assertMarker(X);
        wait.open();
        await sweep;
        Object.assign(fake, { hold: null, mailWait: null });
        assert.equal(stored(Y).alert.status, call ? 'waiting' : 'sent', name);

        age(Y, 11 * MINUTE);
        await Promise.all([lib.sweepDrafts(), lib.sweepDrafts()]);
        assert.equal(unfinishedMail().length, 1, name);
        assert.equal(stored(Y).alert.status, 'sent', name);
    }
});

test('an alert that ends while the new draft is being saved never leaves it stuck on sending', async () => {
    // Whether the alert ends just before the new draft is stored, or just after.
    for (const point of ['before', 'after']) {
        for (const how of ['not sent', 'sent']) {
            forget();
            Object.assign(fake, { rows: {}, mailed: [], hold: null, mailWait: null });
            const name = `${point} ${how}`;
            const { X, Y, change } = await failThenChange();
            fake.mailed = [];
            age(X, 11 * MINUTE);

            const [alerting, saving] = [gate(), gate()];
            const held = new Set();
            const once = (call, result) => (held.has(call) ? null : (held.add(call), result));
            if (how === 'sent') fake.mailWait = alerting.promise;
            fake.hold = (call) => {
                if (call === 'bookings.findOne' && how === 'not sent') return once(call, { after: alerting.promise });
                if (call === 'booking_drafts.updateOne') return once(call, { [point]: saving.promise });
                return null;
            };
            const sweep = lib.sweepDrafts();
            await settle(5);
            assert.equal(stored(X).alert.status, 'sending', name);
            const saved = saveDraft(Y, 2, { ...change, replaces: [X] });
            await settle(5);
            assert.ok(held.has('booking_drafts.updateOne'), name);
            alerting.open();
            await sweep;
            saving.open();
            assert.equal((await saved).status, 200, name);
            await settle();
            Object.assign(fake, { hold: null, mailWait: null });

            assertMarker(X);
            assert.equal(stored(Y).alert.status, how === 'sent' ? 'sent' : 'waiting', name);
            age(Y, 11 * MINUTE);
            await Promise.all([lib.sweepDrafts(), lib.sweepDrafts()]);
            assert.equal(stored(Y).alert.status, 'sent', name);
            assert.equal(unfinishedMail().length, 1, name);
        }
    }
});

test('after a restart, an old booking that was only emailed does not stop the new draft', async () => {
    const { X, Y, change } = await failThenChange();
    fake.dbDown = true;
    assert.equal(await book(X), 200);   // emailed, not saved
    fake.dbDown = false;
    await settle(150);
    assertMarker(X);
    assert.equal((fake.rows.bookings ?? []).length, 0);
    forget();
    await saveDraft(Y, 2, { ...change, replaces: [X] });
    assert.equal(stored(Y).phone, PHONE);
    assert.deepEqual((await list()).data.map((row) => row.id), [Y]);
});

test('no alert starts for the old draft while the new ID is being booked or saved', async () => {
    for (const how of ['booked', 'saved']) {
        forget();
        Object.assign(fake, { rows: {}, mailed: [], hold: null });
        const { X, Y, change } = await failThenChange();
        fake.mailed = [];
        age(X, 11 * MINUTE);
        const wait = gate();
        const call = how === 'booked' ? 'bookings.insertOne' : 'booking_drafts.updateOne';
        let held = false;
        fake.hold = (made) => {
            if (made !== call || held) return null;
            held = true;
            return { before: wait.promise };
        };
        const fields = { ...change, replaces: [X] };
        const working = how === 'booked' ? book(Y, fields) : saveDraft(Y, 2, fields);
        await settle(5);
        assert.equal(held, true);
        await lib.sweepDrafts();
        assert.equal(unfinishedMail().length, 0, how);
        wait.open();
        await working;
        await settle();
        assert.equal(memory.replacing.size, 0);
        assertMarker(X);
        age(Y, 11 * MINUTE);
        await lib.sweepDrafts();
        assert.equal(unfinishedMail().length, how === 'booked' ? 0 : 1, how);
    }
});

test('the new draft was saved but its reply was lost: one is listed and one alert is sent', async () => {
    for (const restarted of [false, true]) {
        forget();
        Object.assign(fake, { rows: {}, mailed: [], hold: null });
        const { X, Y, change } = await failThenChange();
        fake.mailed = [];
        fake.hold = (call) => (call === 'booking_drafts.updateOne' ? { after: Promise.reject(new Error('network')) } : null);
        assert.equal((await saveDraft(Y, 2, { ...change, replaces: [X] })).status, 503);
        fake.hold = null;
        assert.equal(stored(X).closed, undefined);
        if (restarted) forget();
        for (const id of [X, Y]) age(id, 11 * MINUTE);
        if (restarted) assert.deepEqual((await list()).data.map((row) => row.id), [Y]);
        await Promise.all([lib.sweepDrafts(), lib.sweepDrafts()]);
        await settle();
        assert.deepEqual((await list()).data.map((row) => row.id), [Y]);
        await settle();
        assertMarker(X);
        assert.equal(unfinishedMail().length, 1);
    }

    // Deleting the new draft doesn't bring the old one back.
    const { X, Y, change } = await failThenChange();
    fake.hold = (call) => (call === 'booking_drafts.updateOne' ? { after: Promise.reject(new Error('network')) } : null);
    await saveDraft(Y, 2, { ...change, replaces: [X] });
    fake.hold = null;
    forget();
    assert.equal(stored(X).closed, undefined);
    assert.equal((await asAdmin(adminOne.DELETE, Y, 'DELETE')).status, 200);
    await settle();
    assertMarker(X);
    assertMarker(Y);
});

test('details the office deleted do not come back under a new ID, until they are booked', async () => {
    for (const when of ['before', 'during', 'before, then a restart']) {
        forget();
        Object.assign(fake, { rows: {}, hold: null });
        const { X, Y, change } = await failThenChange();
        const fields = { ...change, replaces: [X] };
        const remove = () => asAdmin(adminOne.DELETE, X, 'DELETE');
        if (when === 'during') {
            const wait = gate();
            fake.hold = (call) => (call === 'booking_drafts.updateOne' ? { before: wait.promise } : null);
            const saving = saveDraft(Y, 2, fields);
            await settle(5);
            await remove();
            wait.open();
            await saving;
            fake.hold = null;
        } else {
            await remove();
            if (when !== 'before') forget();
            await saveDraft(Y, 2, fields);
            assert.equal(stored(Y), undefined, 'not even saved and then closed');
        }
        await saveDraft(Y, 3, fields);
        assertMarker(X);
        assert.equal((await list()).total, 0, when);
        assert.equal(await book(Y, fields), 200);
    }

    // The old ID's slow booking arrived after all. That isn't a delete, so the
    // changed details are still saved.
    for (const restarted of [false, true]) {
        const { X, Y } = await failThenChange({ phone: NEW_PHONE });
        assert.equal(await book(X), 200);
        await settle();
        assertMarker(X);
        if (restarted) forget();
        await saveDraft(Y, 2, { phone: NEW_PHONE, replaces: [X] });
        await settle();
        assert.equal(stored(Y).phone, NEW_PHONE);
    }
});

test('saves under the new ID at the same moment never remove each other', async () => {
    for (let i = 0; i < 30; i += 1) {
        const { X, Y, change } = await failThenChange();
        const fields = { ...change, replaces: [X] };
        const jobs = [2, 3, 4].map((seq) => () => saveDraft(Y, seq, { ...fields, name: `v${seq}` }));
        if (i % 2) jobs.reverse();
        fake.hold = () => ({ before: settle(Math.random() * 4) });
        await Promise.all([...jobs.map((job) => job()), saveDraft(X, 1)]);
        fake.hold = null;
        await settle(5);
        assert.equal(stored(Y).name, 'v4');
        assertMarker(X);
    }
});

test('`replaces` cannot touch anything else, stop a booking or show what exists', async () => {
    const [booked, open, untouched, unknown] = Array.from({ length: 4 }, () => input.newRequestId());
    await book(booked);
    await saveDraft(open, 1, { name: 'Jane' });
    await saveDraft(untouched, 1, { name: 'Sam, sharing the phone' });
    await settle();
    const before = structuredClone(fake.rows.bookings.map((row) => ({ ...row, _id: String(row._id) })));

    // A refused, failed or changed booking closes nothing.
    const refused = await bookings.POST(request({ ...BOOKING, name: '', requestId: unknown, replaces: [open] }));
    assert.equal(refused.status, 400);
    assert.equal(await book(booked, { name: 'Mallory', replaces: [open] }), 409);
    Object.assign(fake, { dbDown: true, mailFails: true });
    assert.equal(await book(input.newRequestId(), { replaces: [open] }), 503);
    Object.assign(fake, { dbDown: false, mailFails: false });
    await settle();
    assert.equal(stored(open).name, 'Jane');

    // Bad values and its own ID are ignored.
    const bad = [
        null, 5, 'x', {}, { $ne: null }, [null, {}, [open], 'A'.repeat(24), { $gt: '' }], { 0: open }, true,
    ];
    for (const replaces of bad) {
        const id = input.newRequestId();
        assert.deepEqual(await saveDraft(id, 1, { replaces }), { status: 200, body: { success: true } });
        assert.equal(await book(id, { replaces }), 200);
    }
    const own = input.newRequestId();
    await saveDraft(own, 1, { name: 'Own', replaces: [own] });
    await settle();
    assert.equal(stored(own).name, 'Own');
    assert.equal(stored(open).name, 'Jane');
    const many = Array.from({ length: 30 }, () => input.newRequestId());
    assert.deepEqual(input.readReplaces([many[0], ...many, own], own), many.slice(-10));
    assert.deepEqual(input.readReplaces(open, own), [open]);

    // The replies are the same whatever the old ID is.
    const replies = new Set();
    for (const old of [booked, untouched, unknown]) {
        for (const limit of [false, true]) {
            const ids = [input.newRequestId(), input.newRequestId()];
            const replaces = limit ? [input.newRequestId()] : [old];
            const draft = await saveDraft(ids[0], 1, { replaces });
            const res = await bookings.POST(request({ ...BOOKING, requestId: ids[1], replaces }));
            replies.add(JSON.stringify([draft, res.status, { ...(await res.json()), id: '' }]));
        }
    }
    assert.equal(replies.size, 1);
    await settle();
    assertMarker(untouched);
    assert.equal(stored(open).name, 'Jane', 'only the exact ID is closed');
    const after = fake.rows.bookings.map((row) => ({ ...row, _id: String(row._id) }));
    assert.deepEqual(after.slice(0, before.length), before, 'no booking changes');
});

test('`replaces` cannot add markers without limit, and never stops a draft being saved', async () => {
    const ip = '198.51.100.33';
    const { X, Y, change } = await failThenChange();
    const id = input.newRequestId();
    for (let seq = 1; seq <= 10; seq += 1) {
        const replaces = Array.from({ length: 10 }, () => input.newRequestId());
        assert.equal((await saveDraft(id, seq, { replaces }, { ip })).status, 200);
    }
    await settle();
    assert.equal(stored(id).seq, 10);
    assert.equal(fake.rows.booking_drafts.filter((row) => row.closed).length, 30);

    // A real old draft can still be closed, because that adds nothing.
    assert.equal((await saveDraft(Y, 2, { ...change, replaces: [X] }, { ip })).status, 200);
    await settle();
    assertMarker(X);
});

// ---- alert email ------------------------------------------------------------
test('one alert goes out after 10 minutes, with the details and working links', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1, { pickupLocation: 'M6 <b>J7</b>' });
    age(id, 9 * MINUTE);
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 0, 'not before 10 minutes');

    age(id, 11 * MINUTE);
    await lib.sweepDrafts();
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 1);
    const [mail] = fake.mailed;
    assert.equal(mail.to, 'office@example.test', 'only the office is ever emailed');
    assert.match(mail.subject, /^Unfinished booking/);
    assert.match(mail.html, /<h1[^>]*>Unfinished booking<\/h1>/);
    assert.match(mail.html, /not a confirmed booking/i);
    assert.match(mail.html, /href="tel:\+447700900123"/);
    assert.match(mail.html, /href="https:\/\/wa\.me\/447700900123"/);
    assert.match(mail.text, /^UNFINISHED BOOKING/);
    assert.ok(!mail.html.includes('<b>J7</b>') && !/undefined|null/.test(mail.html + mail.text));
    assert.ok(!(mail.html + mail.text).includes(id));
    assert.equal(stored(id).alert.status, 'sent');

    await saveDraft(id, 2, { name: 'Jane' });
    age(id, 11 * MINUTE);
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 1, 'later changes do not send another');
});

test('two timers at once send one alert', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    await Promise.all([lib.sweepDrafts(), lib.sweepDrafts(), lib.sweepDrafts()]);
    assert.equal(fake.mailed.length, 1);
});

test('saving a draft sets the timer, and the timer sends the alert', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    const wait = memory.sweep.at - Date.now();
    assert.ok(wait > 9.9 * MINUTE && wait < 10.2 * MINUTE, String(wait));
    age(id, 11 * MINUTE);
    lib.scheduleSweep(100);
    await settle();
    assert.equal(fake.mailed.length, 1);
});

test('the last check stops an alert if the draft was booked, deleted, contacted or changed', async () => {
    const changes = {
        booked: (id) => { fake.rows.bookings = [{ _id: new fake.ObjectId(id) }]; },
        deleted: (id) => asAdmin(adminOne.DELETE, id, 'DELETE'),
        contacted: (id) => asAdmin(adminOne.PATCH, id, 'PATCH'),
        changed: (id) => saveDraft(id, 2, { name: 'Still typing' }),
        'being booked': (id) => { memory.running.set(id, {}); },
    };
    for (const [name, change] of Object.entries(changes)) {
        forget();
        fake.rows = {};
        const id = input.newRequestId();
        await saveDraft(id, 1);
        age(id, 11 * MINUTE);
        const claimed = gate();
        fake.hold = (call) => (call === 'booking_drafts.findOneAndUpdate' ? { after: claimed.promise } : null);
        const sweep = lib.sweepDrafts();
        await settle(5);
        assert.equal(stored(id).alert.status, 'sending');
        await change(id);
        claimed.open();
        await sweep;
        fake.hold = null;
        assert.equal(fake.mailed.length, 0, name);
    }
});

test('a failed alert is shown in admin, without the server error, and not repeated', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    fake.mailFails = true;
    await lib.sweepDrafts();
    fake.mailFails = false;
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 1);
    assert.deepEqual([stored(id).alert.status, stored(id).alert.reason], ['failed', 'auth']);
    const { data } = await list();
    assert.doesNotMatch(JSON.stringify(data), /secret-user|\b535\b/);
    assert.deepEqual(input.draftForAdmin(data[0]).alert, { problem: true, text: 'Failed (1 attempt)' });
});

test('after a restart the timer is gone until a save or an admin visit', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    forget();
    assert.equal(memory.sweep.timer, null);
    assert.equal((await list()).total, 1, 'admin still shows the draft');
    assert.ok(memory.sweep.timer, 'opening admin starts the timer again');

    // Stopped part-way through sending: shown as not confirmed, never re-sent.
    stored(id).alert = { status: 'sending', attempts: 1, updatedAt: new Date(Date.now() - 10 * MINUTE) };
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 0);
    assert.match(input.draftForAdmin((await list()).data[0]).alert.text, /^Not confirmed/);

    // Over a day old: no late alert, but still listed.
    const old = input.newRequestId();
    await saveDraft(old, 1);
    age(old, 25 * 60 * MINUTE);
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 0);
    const row = (await list()).data.find((draft) => draft.id === old);
    assert.deepEqual(input.draftForAdmin(row).alert, { problem: true, text: 'Not sent' });
});

test('if the database is down when a check is due, it is tried again', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    forget();
    fake.dbDown = true;
    await lib.sweepDrafts();
    assert.ok(memory.sweep.timer);
    fake.dbDown = false;
    await settle(700);
    assert.equal(fake.mailed.length, 1);
});

test('no alert once a booking with the same phone number was made after the draft', async () => {
    const admin = await createSessionToken();
    const typed = '+44 (0)7700-900 123';
    const ways = {
        website: () => book(input.newRequestId(), { phone: typed }),
        'website, with a form opened before the draft': () => {
            const start = Math.floor((Date.now() - 2 * DAY) / 1000).toString(16).padStart(8, '0');
            return book(start + input.newRequestId().slice(8), { phone: typed });
        },
        'typed in by staff, with an earlier date': async () => {
            const body = { phone: typed, manual: true, bookingDate: '2026-01-15' };
            return (await bookings.POST(request(body, { cookie: admin }))).status;
        },
    };
    for (const [name, makeBooking] of Object.entries(ways)) {
        forget();
        Object.assign(fake, { rows: {}, finds: [] });
        const [id, other] = [input.newRequestId(), input.newRequestId()];
        await saveDraft(id, 1, { name: 'Jane' });
        await saveDraft(other, 1, { name: 'Sam, sharing the phone' });
        assert.equal(await makeBooking(), 200);
        for (const draft of [id, other]) age(draft, 11 * MINUTE);
        await Promise.all([lib.sweepDrafts(), lib.sweepDrafts()]);
        await lib.sweepDrafts();
        assert.equal(unfinishedMail().length, 0, name);

        // Both drafts are kept and still listed.
        const { data, total } = await list();
        assert.equal(total, 2, name);
        assert.deepEqual(data.map((row) => row.name).sort(), ['Jane', 'Sam, sharing the phone']);
        assert.deepEqual(input.draftForAdmin(data[0]).alert, {
            problem: false, text: 'Not sent: a booking was made from this number',
        });

        const search = fake.finds.find((call) => call.name === 'bookings');
        assert.ok(search.options.maxTimeMS > 0);
        assert.ok(search.filter._id.$gte, 'uses the _id index');
        assert.deepEqual(search.options.projection, { phone: 1 });
    }
});

test('an earlier booking, another number or a future date does not stop the alert', async () => {
    const now = () => new Date();
    const days = (n) => new Date(Date.now() + n * DAY);
    const row = (made, extra) => ({
        _id: fake.ObjectId.createFromTime(Math.floor(made / 1000)),
        phone: PHONE, source: 'website', created_at: made, updated_at: made, ...extra,
    });
    // Each is made after the draft, so `now()` is later than the draft too.
    const rows = {
        'booked earlier': () => row(days(-1)),
        'booked earlier, edited since': () => row(days(-1), { updated_at: now() }),
        'another number': () => row(now(), { phone: '07700 900124' }),
        'no usable number': () => row(now(), { phone: null }),
        'added by staff earlier, for a later date': () => row(days(-1), { source: 'manual', created_at: days(1) }),
        'added by staff earlier, dated today, edited since': () => row(days(-1), {
            source: 'manual', created_at: now(), updated_at: now(),
        }),
        'moved to a later date': () => row(days(-1), { created_at: days(1), updated_at: now() }),
    };
    for (const [name, makeRow] of Object.entries(rows)) {
        forget();
        Object.assign(fake, { mailed: [], rows: {} });
        const id = input.newRequestId();
        await saveDraft(id, 1);
        await settle(2);
        fake.rows.bookings = [makeRow()];
        age(id, 11 * MINUTE);
        await lib.sweepDrafts();
        assert.equal(unfinishedMail().length, 1, name);
    }
});

test('a check that fails before sending puts the alert back, and it is sent once later', async () => {
    const failures = {
        'phone check': () => { fake.findFails = (name) => name === 'bookings'; },
        'booking check': () => {
            fake.hold = (call) => (call === 'bookings.findOne' ? { before: Promise.reject(new Error('network')) } : null);
        },
        'draft check': () => {
            fake.hold = (call) => (call === 'booking_drafts.findOne' ? { before: Promise.reject(new Error('network')) } : null);
        },
        'lost reply to the claim': () => {
            fake.hold = (call) => (call === 'booking_drafts.findOneAndUpdate'
                ? { after: Promise.reject(new Error('network')) } : null);
        },
    };
    for (const [name, breakIt] of Object.entries(failures)) {
        forget();
        Object.assign(fake, { rows: {}, mailed: [], hold: null, findFails: null });
        const id = input.newRequestId();
        await saveDraft(id, 1);
        age(id, 11 * MINUTE);
        breakIt();
        await lib.sweepDrafts();
        assert.equal(fake.mailed.length, 0, name);
        assert.equal(stored(id).alert.status, 'waiting', name);
        const wait = memory.sweep.at - Date.now();
        assert.ok(wait > 0.9 * MINUTE, `${name}: not tried again straight away (${wait})`);

        Object.assign(fake, { hold: null, findFails: null });
        await Promise.all([lib.sweepDrafts(), lib.sweepDrafts(), lib.sweepDrafts()]);
        await lib.sweepDrafts();
        assert.equal(fake.mailed.length, 1, name);
        assert.equal(stored(id).alert.status, 'sent', name);
    }
});

test('checks that keep failing stop after a few tries, and admin shows the failure', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    fake.findFails = (name) => name === 'bookings';
    for (let i = 0; i < 12; i += 1) await lib.sweepDrafts();
    assert.equal(fake.finds.filter(({ name }) => name === 'bookings').length, 5);
    fake.findFails = null;
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 0);
    assert.deepEqual(input.draftForAdmin((await list()).data[0]).alert, { problem: true, text: 'Failed' });
});

test('if putting an alert back also fails, it is tried again, then sent once', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    let writes = 0;
    fake.hold = (call) => {
        if (call === 'bookings.findOne') return { before: Promise.reject(new Error('network')) };
        if (call === 'booking_drafts.updateMany' && (writes += 1) === 1) return { before: Promise.reject(new Error('network')) };
        return null;
    };
    await lib.sweepDrafts();
    assert.equal(stored(id).alert.status, 'sending');
    await settle(80);   // past the 5 second retry
    assert.equal(writes, 2);
    assert.equal(stored(id).alert.status, 'waiting');
    assert.ok(memory.sweep.timer);
    fake.hold = null;
    await lib.sweepDrafts();
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 1);
});

test('a late "put it back" cannot undo another sweep\'s claim, so one alert is sent', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    // The first sweep's check fails. Putting the alert back works, but its
    // reply is lost, so the same write is sent again 5 seconds later.
    let writes = 0;
    fake.hold = (call) => {
        if (call === 'bookings.findOne' && !writes) return { before: Promise.reject(new Error('network')) };
        if (call === 'booking_drafts.updateMany' && (writes += 1) === 1) return { after: Promise.reject(new Error('network')) };
        return null;
    };
    await lib.sweepDrafts();
    assert.equal(stored(id).alert.status, 'waiting');

    // Meanwhile, a second sweep is in the middle of sending it.
    const mail = gate();
    fake.mailWait = mail.promise;
    const second = lib.sweepDrafts();
    await settle(80);
    assert.ok(writes >= 2, 'the late write has run');
    assert.equal(stored(id).alert.status, 'sending');
    await Promise.all([lib.sweepDrafts(), lib.sweepDrafts()]);
    mail.open();
    await second;
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 1);
    assert.equal(stored(id).alert.status, 'sent');
});

// ---- closing again ----------------------------------------------------------
test('the list and the sweep close a finished draft that could not be closed before', async () => {
    const helpers = { list, sweep: () => lib.sweepDrafts(), timer: () => settle(700) };
    for (const [name, run] of Object.entries(helpers)) {
        forget();
        Object.assign(fake, { rows: {}, mailed: [] });
        const id = input.newRequestId();
        const newer = input.newRequestId();
        await saveDraft(id, 1, { name: 'Jane' });
        age(id, 11 * MINUTE);
        // Only emailed, so nothing but this app's memory knows it was taken.
        fake.dbDown = true;
        assert.equal(await book(id), 200);
        await settle(1700);   // past the last of finishDraft's own tries
        clearTimeout(memory.sweep.timer);
        memory.sweep.timer = null;
        assert.equal(stored(id).closed, undefined);
        if (name === 'timer') lib.scheduleSweep(MINUTE);
        fake.dbDown = false;
        await saveDraft(newer, 1, { name: 'Jane again' });

        await run();
        await settle();
        assertMarker(id);
        assert.equal(stored(newer).name, 'Jane again', 'a newer draft is not touched');
        forget();   // a restart
        await lib.sweepDrafts();
        assert.deepEqual((await list()).data.map((row) => row.id), [newer], name);
        assert.equal(unfinishedMail().length, 0, name);
    }
});

test('when its own tries run out, finishDraft sets a timer to try again', async () => {
    const id = input.newRequestId();
    fake.dbDown = true;
    await lib.finishDraft(id);
    assert.ok(memory.sweep.timer);
    fake.dbDown = false;
    await settle(700);
    assertMarker(id);
    assert.equal(memory.closing.size, 0);
});

test('closing again waits between tries and stops after a set number', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 11 * MINUTE);
    memory.finished.set(id, Date.now());
    let tries = 0;
    fake.hold = (call) => {
        if (call !== 'booking_drafts.replaceOne') return null;
        tries += 1;
        return { before: Promise.reject(new Error('read only')) };
    };
    for (let i = 0; i < 10; i += 1) {
        assert.equal((await list()).total, 0, 'still hidden');
        await lib.sweepDrafts();
    }
    assert.equal(tries, 1, 'at most once a minute');

    for (let i = 0; i < 40; i += 1) {
        memory.closing.get(id).at = 0;   // a minute later
        await lib.sweepDrafts();
    }
    assert.equal(tries, 20);

    // The same goes for a saved booking's draft, which is found in the list.
    forget();
    tries = 0;
    fake.rows.bookings = [{ _id: new fake.ObjectId(id) }];
    for (let i = 0; i < 10; i += 1) assert.equal((await list()).total, 0);
    assert.equal(tries, 1);
});

test('once an ID has been forgotten, a waiting close cannot remove details saved since', async () => {
    const id = input.newRequestId();
    fake.dbDown = true;
    const closing = lib.finishDraft(id);
    await settle(5);
    fake.dbDown = false;
    for (let i = 0; i < 2000; i += 1) lib.finishDraft(input.newRequestId());
    assert.equal(memory.finished.has(id), false);
    await saveDraft(id, 1, { name: 'New details' });
    await closing;
    assert.equal(stored(id).name, 'New details');
});

// ---- expiry -----------------------------------------------------------------
test('drafts over 30 days old are never shown, and go at the next save or list', async () => {
    const [old, recent, marker] = [1, 2, 3].map(() => input.newRequestId());
    for (const id of [old, recent, marker]) await saveDraft(id, 1);
    await asAdmin(adminOne.DELETE, marker, 'DELETE');
    age(old, 31 * DAY);
    age(marker, 31 * DAY);
    age(recent, 29 * DAY);
    assert.deepEqual((await list()).data.map((row) => row.id), [recent]);
    assert.equal(stored(old), undefined);
    assert.equal(stored(marker), undefined);

    age(recent, 31 * DAY);
    assert.ok(stored(recent), 'kept until a save or list');
    fake.tasks = [];
    await saveDraft(input.newRequestId(), 1);
    for (const task of fake.tasks) await task();
    assert.equal(stored(recent), undefined);
});

test('old drafts stay hidden even if deleting them fails', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    age(id, 31 * DAY);
    fake.hold = (call) => {
        if (call === 'booking_drafts.deleteMany') throw new Error('delete failed');
        return null;
    };
    assert.equal((await list()).total, 0);
});

test('an ID too old to still have its marker cannot save details again', async () => {
    const seconds = Math.floor((Date.now() - 31 * DAY) / 1000).toString(16).padStart(8, '0');
    const id = seconds + input.newRequestId().slice(8);
    assert.deepEqual(await saveDraft(id, 1), { status: 200, body: { success: true } });
    assert.equal(stored(id), undefined);
});

// ---- admin ------------------------------------------------------------------
test('every admin draft route needs a valid session', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    for (const cookie of [undefined, 'v1.9999999999.forged']) {
        const params = { params: Promise.resolve({ id }) };
        assert.equal((await adminList.GET(request(null, { cookie, method: 'GET' }))).status, 401);
        assert.equal((await adminOne.PATCH(request(null, { cookie, method: 'PATCH' }), params)).status, 401);
        assert.equal((await adminOne.DELETE(request(null, { cookie, method: 'DELETE' }), params)).status, 401);
    }
    assert.equal(stored(id).contacted_at, undefined);
    assert.equal(stored(id).phone, PHONE);
});

test('admin lists newest first, marks as contacted, and deletes for good', async () => {
    const [first, second] = [input.newRequestId(), input.newRequestId()];
    await saveDraft(first, 1);
    await saveDraft(second, 1);
    age(first, 20 * MINUTE);
    const before = await list();
    assert.deepEqual([before.total, before.data.map((row) => row.id)], [2, [second, first]]);

    const changedAt = stored(first).updated_at;
    assert.equal((await asAdmin(adminOne.PATCH, first, 'PATCH')).status, 200);
    assert.ok(stored(first).contacted_at instanceof Date);
    assert.equal(stored(first).updated_at, changedAt, 'the 30 days do not start again');
    await lib.sweepDrafts();
    assert.equal(fake.mailed.length, 0, 'no alert once contacted');

    assert.equal((await asAdmin(adminOne.DELETE, first, 'DELETE')).status, 200);
    assertMarker(first);
    forget();
    await saveDraft(first, 50, { name: 'Still open in a tab' });
    assertMarker(first);
    assert.equal((await list()).total, 1);

    assert.equal((await asAdmin(adminOne.DELETE, first, 'DELETE')).status, 404);
    assert.equal((await asAdmin(adminOne.PATCH, first, 'PATCH')).status, 404);
    assert.equal((await asAdmin(adminOne.DELETE, 'bad-id', 'DELETE')).status, 404);
    assert.equal(await book(first), 200, 'the customer can still finish the booking');
});

test('a delete during a save still wins', async () => {
    const id = input.newRequestId();
    await saveDraft(id, 1);
    const wait = gate();
    fake.hold = (call) => (call === 'booking_drafts.updateOne' ? { before: wait.promise } : null);
    const saving = saveDraft(id, 2, { name: 'Late' });
    await settle(5);
    await asAdmin(adminOne.DELETE, id, 'DELETE');
    wait.open();
    await saving;
    assertMarker(id);
});

test('odd stored drafts are made safe to show', () => {
    for (const value of [null, undefined, 123, 0, true, {}, { a: 1 }, [], ['x'], '', 'constructor']) {
        const row = Object.fromEntries(
            [...input.DRAFT_FIELDS, 'id', 'updated_at', 'contacted_at', 'alert'].map((field) => [field, value])
        );
        const shown = input.draftForAdmin(row);
        for (const field of [...input.DRAFT_FIELDS, 'id', 'updated_at', 'contacted_at']) {
            assert.equal(typeof shown[field], 'string');
        }
        assert.equal(typeof shown.alert.text, 'string');
    }
});

// ---- the form's saving hook ---------------------------------------------------
const hook = (globalThis.__hook = {});
const changed = (a, b) => !a || a.some((value, i) => value !== b[i]);
hook.react = {
    useRef: (current) => (hook.slots[hook.next++] ??= { current }),
    useCallback: (fn, deps) => {
        const i = hook.next++;
        if (changed(hook.slots[i]?.deps, deps)) hook.slots[i] = { deps, fn };
        return hook.slots[i].fn;
    },
    useEffect: (run, deps) => {
        const i = hook.next++;
        if (!changed(hook.slots[i]?.deps, deps)) return;
        hook.slots[i] = { deps };
        hook.effects.push(run);
    },
};
const { useBookingDraft: runHook } = await import(HOOK);

test('the saving hook always ends with the details on screen', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const realFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = realFetch; });
    const tick = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
    const wait = async (ms) => {
        t.mock.timers.tick(ms);
        await tick();
    };
    let listeners;
    let sent;
    let latest;
    let id;
    let formData;
    const arrive = (body) => { if (!latest || body.seq > latest.seq) latest = body; };
    const listen = { addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener() {} };
    globalThis.document = { visibilityState: 'visible', ...listen };
    globalThis.window = { ...listen };
    const beacons = [];
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
        sendBeacon: (url, blob) => {
            const req = new Request('http://local/', { method: 'POST', body: blob });
            const send = { url, type: req.headers.get('content-type') };
            sent.push(send);
            beacons.push(req.json().then((body) => { send.body = body; arrive(body); }));
            return true;
        },
    } });
    globalThis.fetch = (url, options) => new Promise((resolve, reject) => {
        const body = JSON.parse(options.body);
        sent.push({
            body, type: options.headers['Content-Type'], arrive: () => arrive(body),
            reply: () => resolve({ ok: true }), lose: () => reject(new TypeError('network')),
        });
    });
    const getId = () => id;
    const replaced = [];
    const getReplaced = () => replaced;
    const show = (change) => {
        formData = { ...formData, ...change };
        Object.assign(hook, { next: 0, effects: [] });
        runHook(formData, getId, getReplaced);
        hook.effects.forEach((run) => run());
    };
    const open = () => {
        hook.slots = [];
        formData = { phone: '', name: '' };
        [listeners, sent, latest, id] = [{}, [], null, input.newRequestId()];
        document.visibilityState = 'visible';
        show({});
    };
    const visible = async (state) => {
        document.visibilityState = state;
        listeners.visibilitychange();
        await Promise.all(beacons.splice(0));
        await tick();
    };
    const leave = async () => {
        listeners.pagehide();
        await Promise.all(beacons.splice(0));
        await tick();
    };
    const A = '01234 567890';
    const B = '01234 56789';

    // A normal save, then leaving: nothing more to send.
    open();
    show({ phone: A });
    await wait(1500);
    sent[0].arrive();
    sent[0].reply();
    await tick();
    await visible('hidden');
    await leave();
    assert.deepEqual([sent.length, sent[0].type, latest.phone], [1, 'application/json', A]);

    // Leaving after a failed save sends one beacon, as JSON the route accepts.
    open();
    show({ phone: A });
    await wait(1500);
    sent[0].lose();
    await tick();
    await visible('hidden');
    await leave();
    assert.deepEqual([sent.length, sent[1].type, latest.phone], [2, 'application/json', A]);
    const beacon = await draftRoute.POST(request(sent[1].body, { type: sent[1].type }));
    assert.equal(beacon.status, 200);
    assert.equal(stored(id).phone, A);

    // A's reply is late, after a beacon with B. Then back to A.
    for (const replyFirst of [true, false]) {
        open();
        show({ phone: A });
        await wait(1500);
        sent[0].arrive();
        show({ phone: B });
        await wait(300);
        await visible('hidden');
        assert.equal(latest.phone, B);
        if (replyFirst) sent[0].reply();
        await tick();
        await visible('visible');
        show({ phone: A });
        await wait(1500);
        if (!replyFirst) sent[0].reply();
        await wait(5000);
        await visible('hidden');
        await leave();
        assert.equal(latest.phone, A, `late reply ${replyFirst ? 'before' : 'after'} changing back`);
    }

    // Fetches only: A is slow, B is saved, and the second A is lost.
    open();
    show({ phone: A });
    await wait(1500);
    sent[0].arrive();
    show({ phone: B });
    await wait(1500);
    sent[1].arrive();
    sent[1].reply();
    await tick();
    show({ phone: A });
    await wait(1500);
    sent[0].reply();
    await tick();
    sent[2].lose();
    await wait(5000);
    await visible('hidden');
    await leave();
    assert.equal(latest.phone, A, 'fetches only');

    // The page is restored after a beacon with B, A is saved, then back to B.
    open();
    show({ phone: B });
    await wait(200);
    await leave();
    show({ phone: A });
    await wait(1500);
    sent.at(-1).arrive();
    sent.at(-1).reply();
    await tick();
    show({ phone: B });
    await wait(300);
    await leave();
    assert.equal(latest.phone, B, 'restored page');

    // A new ID saves the same details again, and says which IDs it replaces,
    // whether it is sent now or on leaving.
    open();
    show({ phone: A });
    await wait(1500);
    sent[0].arrive();
    sent[0].reply();
    await tick();
    assert.deepEqual(sent[0].body.replaces, []);
    const first = id;
    replaced.push(first);
    id = input.newRequestId();
    show({});
    await wait(1500);
    assert.deepEqual([sent.length, sent[1].body.requestId, sent[1].body.replaces], [2, id, [first]]);
    sent[1].lose();
    await tick();
    await leave();
    assert.deepEqual([sent.length, latest.requestId, latest.replaces], [3, id, [first]]);
    assert.ok(latest.seq > sent[1].body.seq);
});
