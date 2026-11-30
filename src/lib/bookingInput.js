// Booking field rules, shared by the booking form, the API, the alert email and
// the admin page, so they all agree on what a usable booking looks like.
//
// No imports on purpose: this runs in the browser and under plain `node --test`.

export const BOOKING_STATUSES = ['new', 'confirmed', 'dispatched', 'completed', 'cancelled', 'lost'];

// Longest value accepted for each text field.
export const FIELD_LIMITS = {
    name: 100,
    phone: 40,
    email: 254,
    pickupLocation: 300,
    dropoffLocation: 300,
    serviceType: 60,
    registrationNumber: 15,
    vehicleMake: 60,
    vehicleModel: 100,
    message: 2000,
};
const MANUAL_MESSAGE_LIMIT = 5000;

const LABELS = {
    name: 'name',
    phone: 'phone number',
    email: 'email address',
    pickupLocation: 'pickup location',
    dropoffLocation: 'drop-off location',
    serviceType: 'service type',
    registrationNumber: 'registration number',
    vehicleMake: 'vehicle make',
    vehicleModel: 'vehicle model',
    message: 'message',
};

const REQUIRED_MESSAGES = {
    pickupLocation: 'Please enter the pickup location.',
    dropoffLocation: 'Please enter the drop-off location.',
    vehicleMake: 'Please enter the vehicle make, or use the registration lookup.',
    vehicleModel: 'Please enter the vehicle model, or use the registration lookup.',
    name: 'Please enter your name.',
    phone: 'Please enter a phone number we can call you on.',
    serviceType: 'Please choose a service type.',
};
const BAD_PHONE = 'Please enter a full phone number, such as 07700 900123. For a number outside the UK, start with + and the country code.';

// Marks that come along when a number is copied from a contacts app.
const INVISIBLE = /[​-‏‪-‮⁠-⁯﻿]/g;

/** Any stored value as text that is safe to show. Never throws. */
export function toText(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'object') {
        try { return JSON.stringify(value) ?? ''; } catch { return ''; }
    }
    return String(value);
}

/**
 * Phone number in international form ("+447700900123"), or null when it is not
 * a plausible number. Accepts UK mobiles and landlines however they are spaced,
 * and other countries' numbers when they start with + or 00.
 */
export function toInternationalPhone(value) {
    const text = toText(value).replace(INVISIBLE, '').trim().replace(/^\(\s*\+/, '+');
    if (!/^\+?[\d\s()./‐-―-]+$/.test(text)) return null;

    let digits = text.replace(/\D/g, '');
    let international = text.startsWith('+');
    if (!international && digits.startsWith('00')) {
        digits = digits.slice(2);
        international = true;
    }

    let uk = null;
    if (digits.startsWith('44') && (international || digits.length >= 11)) uk = digits.slice(2).replace(/^0/, '');
    else if (!international && digits.startsWith('0')) uk = digits.slice(1);
    else if (!international && /^7\d{9}$/.test(digits)) uk = digits;   // leading 0 missed off

    if (uk !== null) {
        // 01 numbers can be one digit shorter. 09 is left out: calling one back
        // is charged at a premium rate.
        return /^(?:[23578]\d{9}|1\d{8,9})$/.test(uk) ? `+44${uk}` : null;
    }
    return international && /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

/** Links for a stored phone number; null where no working link can be made. */
export function phoneLinks(value) {
    const number = toInternationalPhone(value);
    return number
        ? { tel: `tel:${number}`, whatsapp: `https://wa.me/${number.slice(1)}` }
        : { tel: null, whatsapp: null };
}

function cleanText(value, field) {
    return field === 'message' ? value.trim() : value.replace(/\s+/g, ' ').trim();
}

/** What is wrong with one field's text, or null. */
export function fieldProblem(field, value, required = false) {
    const text = cleanText(toText(value), field);
    if (text.length > FIELD_LIMITS[field]) {
        return `Please shorten the ${LABELS[field]} to ${FIELD_LIMITS[field]} characters or fewer.`;
    }
    // At least one letter or number, so spaces or invisible marks don't count.
    if (required && !/[\p{L}\p{N}]/u.test(text)) return REQUIRED_MESSAGES[field];
    if (required && field === 'phone' && !toInternationalPhone(text)) return BAD_PHONE;
    return null;
}

export const STEP_FIELDS = {
    1: ['phone', 'pickupLocation', 'dropoffLocation'],
    2: ['registrationNumber', 'vehicleMake', 'vehicleModel'],
    3: ['name', 'email', 'serviceType', 'message'],
};

/** Problems on one step of the form, in page order: [{ field, message }]. */
export function stepProblems(step, data, { vehicleFound = false } = {}) {
    return STEP_FIELDS[step].flatMap((field) => {
        const optional = ['registrationNumber', 'email', 'message'].includes(field)
            || (vehicleFound && ['vehicleMake', 'vehicleModel'].includes(field));
        const message = fieldProblem(field, data[field], !optional);
        return message ? [{ field, message }] : [];
    });
}

const PUBLIC_REQUIRED = ['phone', 'pickupLocation', 'name', 'serviceType'];

/**
 * Check a booking from the public form. Only customer fields are read, so a
 * public request can never set a status, price, date or source.
 * @returns {{ ok: true, booking: object } | { ok: false, field: string, error: string }}
 */
export function parsePublicBooking(body) {
    const booking = {};
    for (const field of Object.keys(FIELD_LIMITS)) {
        const value = body[field] ?? '';
        if (typeof value !== 'string') {
            return { ok: false, field, error: `The ${LABELS[field]} is not valid.` };
        }
        const error = fieldProblem(field, value, PUBLIC_REQUIRED.includes(field));
        if (error) return { ok: false, field, error };
        booking[field] = cleanText(value, field) || null;
    }
    booking.isRolling = readRolling(body.isRolling);
    booking.passengers = readPassengers(body.passengers);
    return { ok: true, booking };
}

/** The fields an unfinished booking may hold: the public form's, and no others. */
export const DRAFT_FIELDS = Object.keys(FIELD_LIMITS);

/**
 * The filled-in fields worth saving from an unfinished form, or null until the
 * phone number is valid. A field with a problem is left out, so it can't stop
 * the rest being saved.
 */
export function pickDraft(data) {
    if (fieldProblem('phone', data.phone, true)) return null;
    const draft = {};
    for (const field of DRAFT_FIELDS) {
        const text = cleanText(toText(data[field]), field);
        if (text && !fieldProblem(field, text)) draft[field] = text;
    }
    return draft;
}

/**
 * Check an unfinished booking sent by the form. Only the phone is required.
 * @returns {{ ok: true, draft: object } | { ok: false }}
 */
export function parseDraft(body) {
    const draft = {};
    for (const field of DRAFT_FIELDS) {
        const value = body[field] ?? '';
        if (typeof value !== 'string' || fieldProblem(field, value, field === 'phone')) return { ok: false };
        const text = cleanText(value, field);
        if (text) draft[field] = text;
    }
    return { ok: true, draft };
}

/**
 * Check a booking typed in by the signed-in admin. Every field is optional.
 * @returns {{ ok: true, booking: object, status: string, price: number|null, date: string|null }
 *          | { ok: false, error: string }}
 */
export function parseManualBooking(body) {
    const booking = {};
    for (const field of Object.keys(FIELD_LIMITS)) {
        const value = body[field] ?? '';
        if (typeof value !== 'string' && typeof value !== 'number') {
            return { ok: false, error: `The ${LABELS[field]} is not valid.` };
        }
        const text = cleanText(String(value), field);
        const limit = field === 'message' ? MANUAL_MESSAGE_LIMIT : FIELD_LIMITS[field];
        if (text.length > limit) {
            return { ok: false, error: `Please shorten the ${LABELS[field]} to ${limit} characters or fewer.` };
        }
        booking[field] = text || null;
    }
    booking.isRolling = readRolling(body.isRolling);
    booking.passengers = readPassengers(body.passengers);

    const status = body.status || 'new';
    if (!BOOKING_STATUSES.includes(status)) return { ok: false, error: 'The status is not valid.' };

    let price = null;
    if (body.price !== undefined && body.price !== null && body.price !== '') {
        price = ['string', 'number'].includes(typeof body.price) ? Number(body.price) : NaN;
        if (!Number.isFinite(price) || price < 0) return { ok: false, error: 'Price must be a positive number' };
    }

    const date = body.bookingDate || null;
    if (date && (typeof date !== 'string' || Number.isNaN(new Date(date).getTime()))) {
        return { ok: false, error: 'Invalid booking date' };
    }
    return { ok: true, booking, status, price, date };
}

// Whether the vehicle rolls. Anything that isn't a clear yes/no is stored as
// null: "unknown" is a real answer for a job taken over the phone.
function readRolling(value) {
    const v = toText(value).trim().toLowerCase();
    return v === 'yes' || v === 'no' ? v : null;
}

// Number of people travelling with the vehicle. Blank / nonsense becomes null.
function readPassengers(value) {
    if (!['string', 'number'].includes(typeof value) || value === '') return null;
    const num = Number(value);
    return Number.isInteger(num) && num >= 0 && num <= 99 ? num : null;
}

/** Request IDs double as MongoDB _ids, so they must look exactly like one. */
export function isRequestId(value) {
    return typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);
}

const REPLACES_MAX = 10;

/**
 * The older IDs a form says its ID replaces, oldest first. Anything that can't
 * be one is left out, so it can't stop a booking. If there are too many, the
 * newest are kept, because the latest draft is under one of those.
 */
export function readReplaces(value, id) {
    const ids = [value].flat().filter((old) => isRequestId(old) && old !== id);
    return [...new Set(ids)].slice(-REPLACES_MAX);
}

/** New request ID: 4 bytes of time, like a normal ObjectId, then 8 random bytes. */
export function newRequestId() {
    const random = crypto.getRandomValues(new Uint8Array(8));
    return Math.floor(Date.now() / 1000).toString(16).padStart(8, '0')
        + Array.from(random, (b) => b.toString(16).padStart(2, '0')).join('');
}

// An alert still unfinished after this long was probably cut off by a restart.
export const ALERT_STALE_MS = 5 * 60 * 1000;

/** A stored date (Date, text or number) in milliseconds, or NaN. */
function toTime(value) {
    return value instanceof Date || ['string', 'number'].includes(typeof value) ? new Date(value).getTime() : NaN;
}

/** A stored date as ISO text, or '' when it isn't one. */
function toIso(value) {
    const time = toTime(value);
    return Number.isNaN(time) ? '' : new Date(time).toISOString();
}

/** The alert email's state for the admin page, or null when there is nothing to show. */
export function describeEmailAlert(alert, now = Date.now()) {
    if (!alert || typeof alert !== 'object') return null;
    const attempts = Number.isInteger(alert.attempts) ? alert.attempts : 0;
    const tries = attempts ? ` (${attempts} ${attempts === 1 ? 'attempt' : 'attempts'})` : '';
    if (alert.status === 'sent') return { problem: false, text: `Accepted by the mail server${tries}` };
    if (alert.status === 'failed') return { problem: true, text: `Failed${tries}` };
    if (alert.status === 'unconfirmed') return { problem: true, text: `Not confirmed${tries}` };
    if (!['pending', 'sending', 'retrying'].includes(alert.status)) return null;
    const updated = toTime(alert.updatedAt);
    return Number.isNaN(updated) || now - updated > ALERT_STALE_MS
        ? { problem: true, text: `Not confirmed${tries}` }
        : { problem: false, text: `Sending${tries}` };
}

const ADMIN_TEXT_FIELDS = [...Object.keys(FIELD_LIMITS), 'source', 'passengers'];

/** A stored booking with every field the admin page shows in a safe form. */
export function bookingForAdmin(row) {
    const booking = { ...row, id: toText(row?.id ?? row?._id) };
    for (const field of ADMIN_TEXT_FIELDS) booking[field] = toText(row?.[field]);
    booking.status = BOOKING_STATUSES.includes(row?.status) ? row.status : 'new';
    booking.isRolling = readRolling(row?.isRolling) ?? '';
    const price = ['string', 'number'].includes(typeof row?.price) && row.price !== '' ? Number(row.price) : NaN;
    booking.price = Number.isFinite(price) ? price : null;
    booking.created_at = toIso(row?.created_at);
    booking.alert = describeEmailAlert(row?.emailAlert);
    return booking;
}

/** An unfinished booking with every field the admin page shows in a safe form. */
export function draftForAdmin(row, now = Date.now()) {
    const draft = { id: toText(row?.id ?? row?._id) };
    for (const field of DRAFT_FIELDS) draft[field] = toText(row?.[field]);
    draft.updated_at = toIso(row?.updated_at);
    draft.contacted_at = toIso(row?.contacted_at);

    const sent = describeEmailAlert(row?.alert, now);
    if (sent) draft.alert = sent;
    else if (row?.alert?.status === 'skipped') {
        draft.alert = { problem: false, text: 'Not sent: a booking was made from this number' };
    } else if (draft.contacted_at) draft.alert = { problem: false, text: 'Not sent: already contacted' };
    else if (now - toTime(row?.updated_at) < 24 * 60 * 60 * 1000) draft.alert = { problem: false, text: 'Not sent yet' };
    else draft.alert = { problem: true, text: 'Not sent' };
    return draft;
}
