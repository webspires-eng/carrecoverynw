// Unfinished bookings ("drafts"): details from a form that was never sent, kept
// so the office can call the customer back.
//
// They have their own collection, so they can't appear as bookings, revenue, in
// the mobile API or in push alerts. A draft's _id is its form's request ID.
//
// A finished or deleted draft is replaced by a marker with no personal data:
// just the ID, `closed`, a time and, if the office deleted it, `deleted`.
// Saving is one step that only changes an open, older draft. If there is a
// marker, or newer details, that step tries to insert the same _id, and MongoDB
// refuses it. So a late save can't undo either.
//
// If the form has to use a new ID, its new draft lists the IDs it replaces. Only
// once that is saved are their drafts hidden and closed. It carries on from
// them, so there is still at most one alert.
//
// NOT covered: the 10-minute alert timer is lost when the app restarts. It
// starts again at the next draft save or admin visit, for drafts changed in the
// last day. Older ones are only shown in admin. Old drafts are deleted when a
// draft is saved or the list is opened, not at an exact time. A restart also
// stops any tries to close drafts that a new booking replaced.
import { ObjectId } from 'mongodb';
import { connectToDatabase } from '@/lib/db';
import { sendBookingEmail } from '@/lib/email';
import { memory } from '@/lib/bookingMemory';
import { DRAFT_FIELDS, toInternationalPhone } from '@/lib/bookingInput';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const ALERT_AFTER_MS = 10 * MINUTE;
export const ALERT_WINDOW_MS = DAY;      // older drafts are only shown in admin
export const KEEP_MS = 30 * DAY;
const FINISHED_MEMORY_MAX = 2000;
const ALERTED_MEMORY_MAX = 2000;
const WRITE_DELAYS_MS = [0, 5_000, 30_000, 120_000];   // wait before each attempt
const CLOSE_AGAIN_MS = MINUTE;           // at most this often for each draft
const CLOSE_AGAIN_MAX = 20;
const CHECKS_MAX = 5;                    // failed checks before an alert is given up
const PHONE_CHECK_LIMIT_MS = 3_000;
const SWEEP_BATCH = 20;
const LIST_MAX = 200;

const OPEN = { closed: { $ne: true } };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function collections() {
    const { db } = await connectToDatabase();
    return { drafts: db.collection('booking_drafts'), bookings: db.collection('bookings') };
}

/**
 * True while a booking with this ID is being taken, or after its email was
 * sent. Also true while a newer ID for the same form is being booked or saved.
 */
function bookingInProgress(id) {
    return memory.running.has(id) || memory.emails.has(id) || memory.finished.has(id)
        || [...memory.replacing].some((ids) => ids.includes(id));
}

const bookingExists = async (bookings, _id) =>
    Boolean(await bookings.findOne({ _id }, { projection: { _id: 1 } }));

/** Replace a draft, if there is one, with a marker that blocks late saves. */
async function close(drafts, _id) {
    await drafts.replaceOne({ _id }, { closed: true, updated_at: new Date() }, { upsert: true });
}

/** Remember that this ID's booking was taken, or that a newer ID replaced it. */
function noteFinished(id) {
    memory.finished.delete(id);
    memory.finished.set(id, Date.now());
    if (memory.finished.size > FINISHED_MEMORY_MAX) {
        const oldest = memory.finished.keys().next().value;
        memory.finished.delete(oldest);
        memory.closing.delete(oldest);
    }
}

async function tryClose(id) {
    try {
        const { drafts } = await collections();
        await close(drafts, new ObjectId(id));
        memory.closing.delete(id);
        return true;
    } catch (error) {
        console.error('[Drafts] Could not close a draft:', error.message);
        return false;
    }
}

/**
 * A booking was taken, or a newer ID replaced this one: remove this ID's draft.
 * Never throws, and nothing waits for it.
 * If the database is down it tries again for a few minutes, then leaves it to
 * closeAgain. After a restart, a saved booking still blocks its draft (see
 * saveDraft, listDrafts and alertDraft). One that was only emailed leaves no
 * record to check.
 */
export async function finishDraft(id) {
    noteFinished(id);
    if (!memory.closing.has(id)) memory.closing.set(id, { tries: 0, at: 0 });
    for (const delay of WRITE_DELAYS_MS) {
        if (delay) await sleep(delay);
        // Closed by closeAgain, or so old that this ID has been forgotten.
        if (!memory.closing.has(id)) return;
        if (await tryClose(id)) return;
    }
    scheduleSweep(MINUTE);
}

/**
 * Try once more to close a finished booking's draft. The list and the sweep
 * call this as often as they like: it waits between tries, and stops after a
 * set number until the app restarts. Only ever closes this exact ID. Never throws.
 */
async function closeAgain(id) {
    noteFinished(id);
    const { tries, at } = memory.closing.get(id) ?? { tries: 0, at: 0 };
    if (tries >= CLOSE_AGAIN_MAX || Date.now() - at < CLOSE_AGAIN_MS) return;
    memory.closing.set(id, { tries: tries + 1, at: Date.now() });
    await tryClose(id);
}

/** Whether saving this ID would add a new draft. Used for the new-draft limit. */
export async function isNewDraft(id) {
    const { drafts } = await collections();
    return !(await drafts.findOne({ _id: new ObjectId(id) }, { projection: { _id: 1 } }));
}

/**
 * Look at the older drafts a form's new draft replaces.
 * - `deleted`: the office deleted them. Only its own markers say so: one left by
 *   a booking or a newer ID doesn't, even after a restart.
 * - `keep`: what the new draft carries on with: when the form was started, its
 *   alert and when the customer was contacted.
 */
async function readOlder({ drafts, bookings }, older) {
    const ids = older.map((id) => new ObjectId(id));
    const rows = await drafts.find({ _id: { $in: ids } }).toArray();
    const open = rows.filter((row) => !row.closed);
    if (!open.length) {
        const deleted = rows.some((row) => row.deleted)
            && !older.some((id) => memory.finished.has(id))   // booked or replaced
            && !(await bookings.findOne({ _id: { $in: ids } }, { projection: { _id: 1 } }));
        return { deleted };
    }
    const keep = {};
    for (const { created_at: started, contacted_at: contacted, alert } of open) {
        if (started && !(keep.created_at < started)) keep.created_at = started;
        if (contacted) keep.contacted_at = contacted;
        if (alert && alert.status !== 'waiting') keep.alert = alert;
    }
    return { deleted: false, keep };
}

/**
 * Save checked draft details. Does nothing if the booking is done, the draft
 * was deleted, or newer details (a higher `seq`) are already saved.
 *
 * `replaces` lists older IDs the same form used. Their drafts are closed once
 * these details are saved, or if this ID has been booked. Knowing the old ID is
 * the proof (see submitPublicBooking).
 */
export async function saveDraft(id, seq, fields, replaces = []) {
    // Until this ends, no alert can start for the older drafts. One that has
    // already started shows in what readOlder finds.
    memory.replacing.add(replaces);
    try {
        await saveNewest(id, seq, fields, replaces);
    } finally {
        memory.replacing.delete(replaces);
    }
}

async function saveNewest(id, seq, fields, replaces) {
    // A marker lasts as long as a draft. An ID older than that may have lost
    // its marker, so it can't be used to save details again.
    const _id = new ObjectId(id);
    if (_id.getTimestamp().getTime() < Date.now() - KEEP_MS) return;
    if (memory.finished.has(id)) return;

    const { drafts, bookings } = await collections();
    // finishDraft is already dealing with the others.
    const older = replaces.filter((old) => !memory.finished.has(old));
    const closeOlder = () => { for (const old of older) finishDraft(old); };
    if (await bookingExists(bookings, _id)) {
        await close(drafts, _id);
        closeOlder();
        return;
    }

    // Only the first save under the new ID carries on from older drafts.
    const isFirst = older.length > 0 && await isNewDraft(id);
    const { deleted, keep } = isFirst ? await readOlder({ drafts, bookings }, older) : {};
    if (deleted) return;

    const now = new Date();
    const empty = DRAFT_FIELDS.filter((field) => !fields[field]);
    const save = () => drafts.updateOne(
        { _id, ...OPEN, seq: { $lt: seq } },
        {
            $set: { ...fields, seq, updated_at: now },
            $setOnInsert: {
                created_at: now, alert: { status: 'waiting' }, ...(replaces.length ? { replaces } : {}), ...keep,
            },
            ...(empty.length ? { $unset: Object.fromEntries(empty.map((field) => [field, ''])) } : {}),
        },
        { upsert: true }
    );
    try {
        await save();
    } catch (error) {
        if (error?.code !== 11000) throw error;
        // Either the draft is closed or newer, or an older first save was added
        // at the same moment. Trying again tells them apart: it updates an
        // older open draft, and fails the same way otherwise.
        try {
            await save();
        } catch (again) {
            if (again?.code !== 11000) throw again;
            return;   // closed, or newer details are already saved
        }
    } finally {
        // The alert it copied may have ended before this draft was there to update.
        const { claim } = keep?.alert ?? {};
        if (memory.alerted.has(claim)) await saveAlert(claim);
    }

    // The booking may have arrived while this was being saved.
    if (memory.finished.has(id) || await bookingExists(bookings, _id)) {
        await close(drafts, _id);
        closeOlder();
        return;
    }
    // Or the office may have deleted the older drafts.
    if (isFirst && (await readOlder({ drafts, bookings }, older)).deleted) {
        await close(drafts, _id);
        return;
    }
    closeOlder();
    scheduleSweep(ALERT_AFTER_MS + 1000);
}

/** Delete drafts and markers last updated more than 30 days ago. Never throws. */
export async function deleteOldDrafts() {
    try {
        const { drafts } = await collections();
        await drafts.deleteMany({ updated_at: { $lt: new Date(Date.now() - KEEP_MS) } });
    } catch (error) {
        console.error('[Drafts] Could not delete old drafts:', error.message);
    }
}

/** Open drafts for the admin page, newest first. */
export async function listDrafts() {
    await deleteOldDrafts();
    const { drafts, bookings } = await collections();
    const filter = { ...OPEN, updated_at: { $gte: new Date(Date.now() - KEEP_MS) } };
    const [rows, total] = await Promise.all([
        drafts.find(filter).sort({ updated_at: -1 }).limit(LIST_MAX).toArray(),
        drafts.countDocuments(filter),
    ]);

    // Hide any that were booked or replaced but couldn't be closed.
    const booked = await bookings
        .find({ _id: { $in: rows.map((row) => row._id) } }, { projection: { _id: 1 } })
        .toArray();
    const overIds = new Set([
        ...booked.map((row) => String(row._id)),
        ...rows.flatMap((row) => row.replaces ?? []),
    ]);
    const open = rows.map((row) => ({ ...row, id: String(row._id) }));
    for (const { id } of open) {
        if (overIds.has(id) || memory.finished.has(id)) closeAgain(id);   // not awaited
    }

    const data = open
        .filter((row) => !overIds.has(row.id) && !bookingInProgress(row.id));
    scheduleSweep(MINUTE);
    return { data, total: total - (rows.length - data.length) };
}

/** @returns {Promise<boolean>} false when there is no such open draft. */
export async function markDraftContacted(id) {
    const { drafts } = await collections();
    const result = await drafts.updateOne(
        { _id: new ObjectId(id), ...OPEN },
        { $set: { contacted_at: new Date() } }
    );
    return result.matchedCount > 0;
}

/**
 * Permanently remove a draft's details, leaving only the marker. Any drafts it
 * replaced that aren't closed yet go too, or they would be listed again.
 * @returns {Promise<boolean>} false when there is no such open draft.
 */
export async function deleteDraft(id) {
    const { drafts } = await collections();
    const open = { _id: new ObjectId(id), ...OPEN };
    const draft = await drafts.findOne(open, { projection: { replaces: 1 } });
    const result = await drafts.replaceOne(open, { closed: true, deleted: true, updated_at: new Date() });
    if (!result.matchedCount) return false;
    for (const old of draft?.replaces ?? []) finishDraft(old);
    return true;
}

function dueFilter() {
    const now = Date.now();
    return {
        ...OPEN,
        'alert.status': 'waiting',
        contacted_at: null,
        updated_at: { $lte: new Date(now - ALERT_AFTER_MS), $gte: new Date(now - ALERT_WINDOW_MS) },
    };
}

/**
 * Whether a booking with the same phone number was made after this draft was
 * started. People can share a number, so this only decides about the alert.
 *
 * The app adds no other index to bookings, so `_id` narrows the search. A website
 * booking's ID is made when its form is started, on the customer's clock, so
 * the search starts 30 days earlier. The phone is compared here because it is
 * stored as it was typed.
 */
async function bookedSince(bookings, { phone, created_at: since }) {
    const number = toInternationalPhone(phone);
    if (!number || !(since instanceof Date)) return false;

    const idFrom = (time) => ObjectId.createFromTime(Math.floor(time / 1000));
    const rows = await bookings.find(
        {
            _id: { $gte: idFrom(since.getTime() - KEEP_MS) },
            $or: [
                { source: { $ne: 'manual' }, created_at: { $gte: since, $lte: new Date() } },
                // Staff choose a manual booking's created_at. Its _id shows when
                // it was added, to the second, and updated_at is never earlier.
                { source: 'manual', _id: { $gte: idFrom(since.getTime()) }, updated_at: { $gte: since } },
            ],
        },
        { projection: { phone: 1 }, maxTimeMS: PHONE_CHECK_LIMIT_MS }
    ).toArray();
    return rows.some((row) => toInternationalPhone(row.phone) === number);
}

/** Try a write, then a few more times in the background. Never throws. */
async function writeWithRetries(write) {
    const attempt = async () => {
        try {
            await write();
            return true;
        } catch (error) {
            console.error('[Drafts] Could not save an alert status:', error.message);
            return false;
        }
    };
    if (await attempt()) return;
    (async () => {
        for (const delay of WRITE_DELAYS_MS.slice(1)) {
            await sleep(delay);
            if (await attempt()) {
                scheduleSweep(MINUTE);   // it may be waiting again
                return;
            }
        }
    })();
}

/**
 * Save an alert's latest result to every draft that has its claim. There can be
 * two for a moment: the old draft, and a new one that copied its alert.
 */
function saveAlert(claim) {
    const alert = memory.alerted.get(claim);
    return writeWithRetries(async () => {
        const { drafts } = await collections();
        await drafts.updateMany(
            { ...OPEN, 'alert.status': 'sending', 'alert.claim': claim },
            { $set: { alert } }
        );
    });
}

/**
 * Send one draft's alert, if it is still due. It is only ever sent once. If a
 * check fails before sending, the draft goes back to waiting, up to a limit.
 */
async function alertDraft(due) {
    const id = String(due._id);
    if (bookingInProgress(id)) return;
    const _id = new ObjectId(id);

    // Marks this attempt. Without it, a late write from here could put back an
    // alert that another sweep has since claimed, and it would be sent twice.
    // There's no _id in the filter because a new draft may have taken it over.
    const claim = new ObjectId().toString();
    const setAlert = (alert) => {
        // Noted first, so a new draft saved at the same moment can't miss it:
        // either this write finds that draft, or its save finds this note.
        memory.alerted.set(claim, alert);
        if (memory.alerted.size > ALERTED_MEMORY_MAX) memory.alerted.delete(memory.alerted.keys().next().value);
        return saveAlert(claim);
    };

    let checks = due.alert?.checks ?? 0;
    let draft;
    try {
        const { drafts, bookings } = await collections();
        // Only one caller can change "waiting" to "sending".
        const claimed = await drafts.findOneAndUpdate(
            { _id, ...dueFilter() },
            {
                $set: {
                    'alert.status': 'sending', 'alert.attempts': 1, 'alert.updatedAt': new Date(), 'alert.claim': claim,
                },
            },
            { returnDocument: 'after' }
        );
        if (!claimed) return;
        checks = claimed.alert.checks ?? 0;

        // The slowest check goes first, so the others are as recent as possible.
        const bookedElsewhere = await bookedSince(bookings, claimed);

        // Last check before sending: was it booked, replaced, deleted, contacted
        // or changed? A new draft that took over this alert gets it back.
        const [booked, replaced, latest] = await Promise.all([
            bookingExists(bookings, _id),
            drafts.findOne({ ...OPEN, replaces: id }, { projection: { _id: 1 } }),
            drafts.findOne({ _id, ...OPEN }),
        ]);
        if (booked || replaced) {
            await closeAgain(id);
            if (replaced) await setAlert({ status: 'waiting', checks });
            return;
        }
        if (!latest) return;
        if (bookingInProgress(id) || latest.contacted_at || latest.seq !== claimed.seq) {
            await setAlert({ status: 'waiting', checks });
            return;
        }
        if (bookedElsewhere) {
            await setAlert({ status: 'skipped', updatedAt: new Date() });
            return;
        }
        draft = latest;
    } catch (error) {
        console.error('[Drafts] Could not check a draft before its alert:', error.message);
        checks += 1;
        await setAlert(checks < CHECKS_MAX
            ? { status: 'waiting', checks }
            : { status: 'failed', attempts: 0, reason: 'check', updatedAt: new Date() });
        return;
    }

    // From here on it may have been sent, so it must never go back to waiting.
    const result = await sendBookingEmail(
        { ...draft, created_at: draft.updated_at },
        { unfinished: true, messageKey: `unfinished-${id}` }
    );
    await setAlert({
        status: result.ok ? 'sent' : 'failed',
        attempts: 1,
        reason: result.ok ? null : result.reason,
        updatedAt: new Date(),
    });
}

/** Close finished drafts, send every alert that is due, then set the next timer. */
export async function sweepDrafts() {
    let next = null;
    try {
        const { drafts } = await collections();
        const due = await drafts.find(dueFilter()).sort({ updated_at: 1 }).limit(SWEEP_BATCH).toArray();
        const finished = due.map((row) => String(row._id)).filter((id) => memory.finished.has(id));
        for (const id of new Set([...memory.closing.keys(), ...finished])) await closeAgain(id);
        for (const row of due) await alertDraft(row);

        const [waiting] = await drafts
            .find({ ...dueFilter(), updated_at: { $gte: new Date(Date.now() - ALERT_WINDOW_MS) } })
            .sort({ updated_at: 1 })
            .limit(1)
            .toArray();
        if (waiting) next = Math.max(MINUTE, waiting.updated_at.getTime() + ALERT_AFTER_MS + 1000 - Date.now());
        if ([...memory.closing.values()].some(({ tries }) => tries < CLOSE_AGAIN_MAX)) next = MINUTE;
    } catch (error) {
        console.error('[Drafts] Could not check for unfinished bookings:', error.message);
        next = MINUTE;
    }
    if (next) scheduleSweep(next);
}

/** Make sure a check runs within `delay` ms. An earlier one already set is kept. */
export function scheduleSweep(delay) {
    const { sweep } = memory;
    const at = Date.now() + delay;
    if (sweep.timer && sweep.at <= at) return;
    clearTimeout(sweep.timer);
    sweep.at = at;
    sweep.timer = setTimeout(() => {
        sweep.timer = null;
        sweepDrafts();
    }, delay);
    sweep.timer.unref?.();   // never keeps the app from shutting down
}
