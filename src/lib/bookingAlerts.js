// Saving public bookings, and making sure the office hears about them.
//
// - A booking's _id is the form's request ID, so MongoDB itself refuses a
//   second copy, even when two copies arrive at the same moment.
// - The alert email is retried a few times after the customer has had their
//   reply, and its state is kept on the booking for the admin page.
// - If the booking can't be saved, it is emailed using the environment's mail
//   settings instead. It only counts as received if the mail server accepts it.
// - An ID only works with the first details sent with it. Changed details need
//   a new ID, because a slow save or email of the first ones may still finish.
//
// - When the form has to use a new ID, it also sends its old ones (`replaces`).
//   Once the new booking is saved or emailed, only their drafts are closed.
//
// NOT covered: retries and the app's memory are lost if it restarts. Memory
// also drops a booking after a day, or sooner if there are thousands. A booking
// left part-way shows in admin as "Not confirmed". It is never re-sent
// automatically, because its email may already have gone. If the customer
// sends it again, see handleRepeat.
import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { connectToDatabase } from '@/lib/db';
import { sendBookingEmail } from '@/lib/email';
import { finishDraft } from '@/lib/bookingDrafts';
import { memory } from '@/lib/bookingMemory';

// Time limits. Together they stay under the form's own 25 second limit.
const SAVE_LIMIT_MS = 6_000;
const FALLBACK_LIMIT_MS = 12_000;

const RETRY_DELAYS_MS = [0, 5_000, 20_000];   // wait before each attempt
const ATTEMPT_LIMIT_MS = 45_000;
const RECORD_LIMIT_MS = 5_000;
const MAX_TOTAL_ATTEMPTS = 9;                 // including customer retries
const REMEMBER_MS = 24 * 60 * 60 * 1000;
const REMEMBER_MAX = 5000;
const DELIVERING_MAX = 5000;                  // saved bookings being emailed at once

const TIMED_OUT = Symbol('timed out');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function within(promise, ms) {
    let timer;
    const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(TIMED_OUT), ms); });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** The alert state a new booking starts with. */
export function newEmailAlert() {
    return { status: 'pending', attempts: 0, updatedAt: new Date() };
}

/** Save the alert's state. A finished "sent" is never replaced. */
async function recordAlert(id, fields) {
    const set = { 'emailAlert.updatedAt': new Date() };
    for (const [key, value] of Object.entries(fields)) set[`emailAlert.${key}`] = value;
    const write = connectToDatabase()
        .then(({ db }) => db.collection('bookings').updateOne(
            { _id: new ObjectId(id), 'emailAlert.status': { $ne: 'sent' } },
            { $set: set }
        ))
        .then(() => true, (error) => {
            console.error('[Bookings] Could not save the alert status:', error.message);
            return false;
        });
    return (await within(write, RECORD_LIMIT_MS)) === true;
}

function recordResult(id, result, attempts) {
    return recordAlert(id, result.ok
        ? { status: 'sent', attempts, reason: null }
        : { status: 'failed', attempts, reason: result.reason });
}

function hashBooking(booking) {
    return createHash('sha256').update(JSON.stringify(Object.entries(booking).sort())).digest('hex');
}

/** Drop an email's result once its booking is dropped and nothing is using it. */
function forgetEmail(id) {
    if (memory.known.has(id) || memory.delivering.has(id) || memory.emails.get(id)?.active) return;
    memory.emails.delete(id);
}

/**
 * Drop the oldest bookings from memory: all those over a day old, and enough
 * others to leave room for one more. Unsaved work is only dropped for its age,
 * so a save that never ends can't stay here for good. A saved booking that is
 * only being emailed can be dropped, because MongoDB remembers it. The email
 * itself stays in memory until it ends, so it can't be sent twice.
 */
function forgetOld() {
    const oldest = Date.now() - REMEMBER_MS;
    for (const [id, { at, working, emailing, saved }] of memory.known) {
        const expired = at < oldest;
        if (!expired) {
            if (memory.known.size < REMEMBER_MAX) return;
            if (working || (emailing && !saved)) continue;
        }
        memory.known.delete(id);
        if (expired) memory.emails.delete(id);
        else forgetEmail(id);
        memory.forgotten = Math.max(memory.forgotten, at);
    }
}

/** This ID's booking is in MongoDB, so an email being sent no longer keeps it in memory. */
function noteSaved(id) {
    const known = memory.known.get(id);
    if (known) known.saved = true;
}

/** Remember an ID and its details, at least until `work` ends. Returns `work`. */
function track(id, hash, work, count = 'working') {
    const known = memory.known.get(id) ?? { hash, working: 0, emailing: 0, saved: false, at: 0 };
    const touch = (change) => {
        known[count] += change;
        known.at = Date.now();
        memory.known.delete(id);   // move it to the end: newest last
        memory.known.set(id, known);
    };
    touch(1);
    const done = () => { if (memory.known.get(id) === known) touch(-1); };
    work.then(done, done);
    return work;
}

/**
 * Email one booking. Every send goes through here: while one is running, or
 * once one has worked, callers share its result instead of sending another.
 * Only a failed send can be tried again.
 */
function emailOnce(id, booking, options = {}) {
    const hash = hashBooking(booking);
    const existing = memory.emails.get(id);
    if (existing) {
        // An email with other details says nothing about these ones.
        return existing.hash === hash ? existing.sending : Promise.resolve({ ok: false, reason: 'other' });
    }

    // After a restart, the same ID can be emailed with other details. With the
    // same Message-ID, a mailbox could hide the second email.
    const email = { hash, active: true };
    email.sending = sendBookingEmail(booking, { ...options, messageKey: `${id}-${hash.slice(0, 12)}` })
        .catch(() => ({ ok: false, reason: 'other' }))
        .then((result) => {
            email.active = false;
            if (!result.ok && memory.emails.get(id) === email) memory.emails.delete(id);
            forgetEmail(id);
            return result;
        });
    memory.emails.set(id, email);
    return email.sending;
}

/**
 * Email the office about a saved booking, trying up to three times. If that is
 * already happening for this ID, it shares that instead of starting again.
 * If too many are being sent, it's marked as failed, for admin to show.
 * Never throws. Run it after the reply, with after().
 */
export function deliverBookingEmail(id, booking, previousAttempts = 0) {
    const current = memory.delivering.get(id);
    if (current) return current.work;
    const full = memory.delivering.size >= DELIVERING_MAX || memory.emails.size >= REMEMBER_MAX + DELIVERING_MAX;
    if (full && !memory.emails.has(id)) return recordResult(id, { ok: false, reason: 'busy' }, previousAttempts);

    const work = deliver(id, booking, previousAttempts).finally(() => {
        memory.delivering.delete(id);
        forgetEmail(id);
    });
    memory.delivering.set(id, { hash: hashBooking(booking), work });
    return work;
}

async function deliver(id, booking, previousAttempts) {
    let attempts = previousAttempts;
    let result = { ok: false, reason: 'other' };

    for (const [index, delay] of RETRY_DELAYS_MS.entries()) {
        if (delay) await sleep(delay);
        attempts += 1;
        await recordAlert(id, { status: 'sending', attempts });

        const sending = emailOnce(id, booking);
        result = await within(sending, ATTEMPT_LIMIT_MS);

        if (result === TIMED_OUT) {
            // It may still go through, so starting another could send it twice.
            await recordAlert(id, { status: 'unconfirmed', attempts, reason: 'timeout' });
            sending.then((late) => recordResult(id, late, attempts));
            return;
        }
        if (result.ok) break;
        if (index < RETRY_DELAYS_MS.length - 1) {
            await recordAlert(id, { status: 'retrying', attempts, reason: result.reason });
        }
    }
    await recordResult(id, result, attempts);
}

async function insertBooking(id, booking, hash) {
    const { db } = await connectToDatabase();
    const now = new Date();
    try {
        await db.collection('bookings').insertOne({
            _id: new ObjectId(id),
            ...booking,
            status: 'new',
            source: 'website',
            price: null,
            requestHash: hash,
            emailAlert: newEmailAlert(),
            created_at: now,
            updated_at: now,
        });
        noteSaved(id);
        return 'inserted';
    } catch (error) {
        if (error?.code === 11000) return 'duplicate';
        throw error;
    }
}

/** A repeat of a saved booking: same details are fine, anything else is refused. */
async function handleRepeat(id, booking, hash, finishDrafts) {
    const { db } = await connectToDatabase();
    const bookings = db.collection('bookings');
    const _id = new ObjectId(id);
    const existing = await bookings.findOne({ _id }, { projection: { requestHash: 1, emailAlert: 1 } });
    if (existing?.requestHash !== hash) {
        // If these details were already emailed (the database was down, after
        // a restart), a new ID would email them twice.
        const email = memory.emails.get(id);
        if (email?.hash === hash && (await email.sending).ok) return { outcome: 'emailed' };
        // The ID belongs to the saved details, so a repeat of those still works.
        const known = memory.known.get(id);
        if (known) known.hash = existing?.requestHash;
        return { outcome: 'conflict' };
    }
    noteSaved(id);
    finishDrafts();

    // A failed alert is tried again. So is one that never started, which
    // happens when the save's reply was lost and its fallback email failed.
    // But if the app has restarted, or memory has dropped bookings used since
    // then, that email may have worked. It is left for admin, which shows it as
    // "Not confirmed". Changing the status and checking it are one step, so two
    // repeats can't both claim it.
    const retry = ['failed'];
    if (existing.emailAlert?.updatedAt > memory.forgotten) retry.push('pending');
    const claimed = await bookings.findOneAndUpdate(
        { _id, 'emailAlert.status': { $in: retry }, 'emailAlert.attempts': { $lt: MAX_TOTAL_ATTEMPTS } },
        { $set: { 'emailAlert.status': 'sending', 'emailAlert.updatedAt': new Date() } },
        { returnDocument: 'after', projection: { emailAlert: 1 } }
    );
    return {
        outcome: 'saved',
        isNew: false,
        task: claimed ? () => deliverBookingEmail(id, booking, claimed.emailAlert.attempts) : null,
    };
}

/** handleRepeat, but an error is a plain failure. */
function checkRepeat(id, booking, hash, finishDrafts) {
    return track(id, hash, handleRepeat(id, booking, hash, finishDrafts).catch((error) => {
        console.error('[Bookings] Could not check a repeat booking:', error.message);
        return { outcome: 'failed' };
    }));
}

async function submit(id, booking, hash, replaces) {
    // Not awaited: drafts never hold up a booking.
    const finishDrafts = () => { for (const draft of [id, ...replaces]) finishDraft(draft); };

    const saving = track(id, hash, insertBooking(id, booking, hash).catch((error) => {
        console.error('[Bookings] Could not save a booking:', error.message);
        return 'error';
    }));
    const saved = await within(saving, SAVE_LIMIT_MS);

    if (saved === 'inserted') {
        finishDrafts();
        return { outcome: 'saved', isNew: true, task: () => deliverBookingEmail(id, booking) };
    }
    if (saved === 'duplicate') {
        const checking = checkRepeat(id, booking, hash, finishDrafts);
        const repeat = await within(checking, SAVE_LIMIT_MS);
        if (repeat !== TIMED_OUT) return repeat;
        checking.then((late) => late.task?.());   // it may have claimed the alert
        return { outcome: 'failed' };
    }

    const email = track(id, hash, emailOnce(id, booking, { envOnly: true, notSaved: true }), 'emailing');
    email.then((result) => { if (result.ok) finishDrafts(); });
    if (saved === TIMED_OUT) {
        // The save may still finish, or find an earlier try had been saved.
        // The alert then waits for this email, and only sends another if this
        // one fails.
        saving.then(async (late) => {
            if (late === 'inserted') {
                finishDrafts();
                deliverBookingEmail(id, booking);
            } else if (late === 'duplicate') {
                (await checkRepeat(id, booking, hash, finishDrafts)).task?.();
            }
        });
    }
    const sent = await within(email, FALLBACK_LIMIT_MS);
    return { outcome: sent !== TIMED_OUT && sent.ok ? 'emailed' : 'failed' };
}

/**
 * Take a checked public booking. Safe to call again with the same ID.
 *
 * `replaces` comes from the request (see readReplaces), but needs no other
 * proof. An old ID has 64 random bits, and no reply shows whether it exists.
 * Only its form, our admin and our office emails (in the Message-ID) have it.
 * Anyone else who got it could already overwrite its draft, or close it by
 * booking with it. It can't be used to change a booking. The phone number can't
 * be the proof, because correcting it is a common reason for a new ID.
 *
 * @returns {Promise<{ outcome: 'saved'|'emailed'|'conflict'|'failed',
 *                     isNew?: boolean, task?: (() => Promise<void>)|null }>}
 *          `task` sends the alert; run it after the reply.
 */
export async function submitPublicBooking(id, booking, replaces = []) {
    const hash = hashBooking(booking);
    forgetOld();
    const known = memory.known.get(id);
    const used = known ?? memory.delivering.get(id) ?? memory.emails.get(id);
    if (used && used.hash !== hash) return { outcome: 'conflict' };
    const running = memory.running.get(id);
    if (running) {
        if (running.hash !== hash) return { outcome: 'conflict' };
        // The first copy does the work; this one only shares its answer.
        return { outcome: (await running.promise).outcome, isNew: false, task: null };
    }
    // Unsaved work fills memory, so there is no room to remember this one.
    // Without that it could be booked or emailed twice.
    if (!known && memory.known.size >= REMEMBER_MAX) return { outcome: 'failed' };

    memory.replacing.add(replaces);   // no alerts for these drafts meanwhile
    const promise = submit(id, booking, hash, replaces).finally(() => {
        memory.running.delete(id);
        memory.replacing.delete(replaces);
    });
    memory.running.set(id, { hash, promise });
    return track(id, hash, promise);
}
