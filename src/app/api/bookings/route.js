import { NextResponse, after } from 'next/server';
import { ObjectId } from 'mongodb';
import { connectToDatabase } from '@/lib/db';
import { sendBookingPush } from '@/lib/push';
import { requireAdmin } from '@/lib/adminSession';
import { parsePaging, searchRegex } from '@/lib/queryGuards';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp, isJsonRequest, readJsonObject } from '@/lib/requestGuards';
import { submitPublicBooking } from '@/lib/bookingAlerts';
import {
    ALERT_STALE_MS, BOOKING_STATUSES, isRequestId, parseManualBooking, parsePublicBooking, readReplaces,
} from '@/lib/bookingInput';

const MAX_BODY_BYTES = 32 * 1024;

// Per IP. Mobile networks put many customers behind one address, so these are
// far above normal use and only slow down a flood. There is no overall limit:
// a spammer could use it up and block real customers.
const REQUEST_LIMIT = { max: 120, windowMs: 10 * 60 * 1000 };
const BOOKING_LIMIT = { max: 30, windowMs: 10 * 60 * 1000 };

const SAVED = 'Booking created successfully';
const UNREADABLE = 'Your request could not be read. Please try again, or call us.';
const NOT_TAKEN = 'We could not take your booking online. Please call us.';

function refuse(error, status, extra = {}, headers = {}) {
    return NextResponse.json({ success: false, error, ...extra }, { status, headers });
}

function tooMany(retryAfter) {
    return refuse(
        'There have been a lot of requests from your connection. Please call us, or try again in a few minutes.',
        429, {}, { 'Retry-After': String(retryAfter) }
    );
}

// GET all bookings
export async function GET(request) {
    // Customer and admin data: signed-in admins only.
    const admin = await requireAdmin(request);
    if (!admin.ok) {
        return NextResponse.json({ success: false, error: admin.error }, { status: admin.status });
    }

    try {
        const { searchParams } = new URL(request.url);
        const { page, limit, offset } = parsePaging(searchParams, { defaultLimit: 25 });
        const regex = searchRegex(searchParams.get('search'));
        const status = searchParams.get('status') || '';

        const { db } = await connectToDatabase();
        const filter = {};

        if (regex) {
            filter.$or = [
                { name: regex },
                { phone: regex },
                { email: regex },
                { pickupLocation: regex },
                { dropoffLocation: regex },
                { registrationNumber: regex },
            ];
        }

        if (status && status !== 'all') {
            filter.status = status;
        }

        // New bookings whose alert email failed or was never confirmed. Not
        // filtered or paged, so the admin page can always show them.
        const alertProblemFilter = {
            status: 'new',
            $or: [
                { 'emailAlert.status': { $in: ['failed', 'unconfirmed'] } },
                {
                    'emailAlert.status': { $in: ['pending', 'sending', 'retrying'] },
                    'emailAlert.updatedAt': { $lt: new Date(Date.now() - ALERT_STALE_MS) },
                },
            ],
        };

        const [rows, total, countsAgg, problemRows, alertProblemTotal] = await Promise.all([
            db.collection('bookings')
                .find(filter)
                .sort({ created_at: -1 })
                .skip(offset)
                .limit(limit)
                .toArray(),
            db.collection('bookings').countDocuments(filter),
            db.collection('bookings').aggregate([
                { $group: { _id: '$status', count: { $sum: 1 }, revenue: { $sum: { $ifNull: ['$price', 0] } } } }
            ]).toArray(),
            db.collection('bookings')
                .find(alertProblemFilter, { projection: { name: 1, phone: 1, pickupLocation: 1, emailAlert: 1 } })
                .sort({ created_at: -1 })
                .limit(20)
                .toArray(),
            db.collection('bookings').countDocuments(alertProblemFilter),
        ]);

        // requestHash is only used to recognise a repeated request.
        const present = (row) => {
            const shown = { ...row, id: String(row._id) };
            delete shown.requestHash;
            return shown;
        };
        const data = rows.map(present);

        // Global status counts (unfiltered) for the dashboard stat cards / tabs.
        // Revenue = total job value of completed bookings.
        const counts = { total: 0, revenue: 0 };
        for (const c of countsAgg) {
            // The admin page shows an unknown status as "new", so count it there.
            const key = BOOKING_STATUSES.includes(c._id) ? c._id : 'new';
            counts[key] = (counts[key] || 0) + c.count;
            counts.total += c.count;
            if (c._id === 'completed') counts.revenue += c.revenue || 0;
        }

        return NextResponse.json({
            success: true,
            data,
            counts,
            alertProblems: { total: alertProblemTotal, data: problemRows.map(present) },
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        console.error('Bookings GET error:', error);
        return refuse('Could not load bookings. Please try again.', 500);
    }
}

// POST create new booking: from the public form, or typed in by the admin
// (manual: true), which needs an admin session.
export async function POST(request) {
    try {
        // Before the limits, so another website can't use up a customer's.
        if (!isJsonRequest(request)) return refuse(UNREADABLE, 415);

        const admin = await requireAdmin(request);
        const ip = admin.ok ? null : clientIp(request);

        if (ip) {
            const limit = checkRateLimit(`booking:request:${ip}`, REQUEST_LIMIT);
            if (!limit.ok) return tooMany(limit.retryAfter);
        }

        const read = await readJsonObject(request, MAX_BODY_BYTES);
        if (!read.ok) {
            return read.status === 413
                ? refuse('Your request is too long. Please shorten it, or call us.', 413)
                : refuse(UNREADABLE, 400);
        }
        const { body } = read;

        if (body.manual) {
            return admin.ok ? await createManualBooking(body) : refuse(admin.error, admin.status);
        }

        const parsed = parsePublicBooking(body);
        if (!parsed.ok) return refuse(parsed.error, 400, { field: parsed.field });

        // Pages opened before this was added don't send an ID, so make one.
        const id = body.requestId ?? new ObjectId().toString();
        if (!isRequestId(id)) return refuse(UNREADABLE, 400);

        if (ip) {
            const limit = checkRateLimit(`booking:new:${ip}`, BOOKING_LIMIT);
            if (!limit.ok) return tooMany(limit.retryAfter);
        }

        const { booking } = parsed;
        const { outcome, isNew, task } = await submitPublicBooking(id, booking, readReplaces(body.replaces, id));

        // after() runs these once the reply has gone, so the customer never
        // waits for them, and never sees them fail.
        if (task) after(task);
        if (isNew) {
            after(() => sendBookingPush({
                id, name: booking.name, pickupLocation: booking.pickupLocation, serviceType: booking.serviceType,
            }));
        }

        if (outcome === 'saved') return NextResponse.json({ success: true, id, message: SAVED });
        if (outcome === 'emailed') return NextResponse.json({ success: true, message: 'Booking received' });
        if (outcome === 'conflict') {
            return refuse('We could not match this request. Please try again, or call us.', 409, { code: 'new-id' });
        }
        return refuse(NOT_TAKEN, 503);
    } catch (error) {
        console.error('Bookings POST error:', error);
        return refuse(NOT_TAKEN, 500);
    }
}

async function createManualBooking(body) {
    const parsed = parseManualBooking(body);
    if (!parsed.ok) return refuse(parsed.error, 400);
    const { booking, status, price, date } = parsed;

    // Manual bookings can be backdated.
    let createdAt = new Date();
    if (date) {
        createdAt = new Date(date);
        // Date-only value: keep the current time of day rather than midnight
        if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            const now = new Date();
            createdAt.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), 0);
        }
    }

    try {
        const { db } = await connectToDatabase();
        const result = await db.collection('bookings').insertOne({
            ...booking,
            status,
            source: 'manual',
            price,
            created_at: createdAt,
            updated_at: new Date(),
        });
        const id = result.insertedId.toString();

        // No email: the business already knows about it. Push still runs,
        // because whoever took the call may not be holding the phone.
        after(() => sendBookingPush({
            id, name: booking.name, pickupLocation: booking.pickupLocation, serviceType: booking.serviceType,
        }));
        return NextResponse.json({ success: true, id, message: SAVED });
    } catch (error) {
        console.error('Manual booking error:', error);
        return refuse('Could not save the booking. Please try again.', 500);
    }
}
