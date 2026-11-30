// Stores visit records ("journeys") for visitors who allow it.
//
// A journey has a random ID, how the visit started, the hour it started, and
// its events in order. Exact times aren't kept: with few bookings, they would
// show whose visit it was. It is never linked to a booking.
//
// MongoDB deletes each one 30 days after it starts. Nothing is saved unless the
// index that does this exists. If the visitor changes their mind, the journey
// is replaced by a marker, so an event still on its way can't bring it back.
import { ObjectId } from 'mongodb';
import { getAllActiveSlugs } from '@/lib/areas';
import { connectToDatabase } from '@/lib/db';
import { ENQUIRIES, OTHER_PAGE, townIn } from '@/lib/journeyInput';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const KEEP_DAYS = 30;
// The room left after page views is for calls and bookings.
export const PAGES_MAX = 60;
export const EVENTS_MAX = 100;
const TOP_TOWNS = 15;
const QUERY_LIMIT_MS = 5000;

const OPEN = { closed: { $ne: true } };
const thisHour = () => new Date(Math.floor(Date.now() / HOUR) * HOUR);

let indexPromise = null;

async function getCollection() {
    const { db } = await connectToDatabase();
    const collection = db.collection('customer_journeys');
    indexPromise ??= collection
        .createIndex({ started_at: 1 }, { expireAfterSeconds: KEEP_DAYS * DAY / 1000, name: 'started_at_ttl' })
        .catch((error) => {
            indexPromise = null;
            throw error;
        });
    await indexPromise;
    return collection;
}

export async function journeyExists(id) {
    const journeys = await getCollection();
    return Boolean(await journeys.findOne({ _id: new ObjectId(id) }, { projection: { _id: 1 } }));
}

/** A made-up town could be text someone typed. If towns can't be read, none is kept. */
async function realPath(path) {
    const town = townIn(path);
    return !town || (await getAllActiveSlugs()).includes(town) ? path : OTHER_PAGE;
}

/** Add one event. Does nothing if the journey is full or was deleted. */
export async function addEvent(id, sent, source) {
    const event = { ...sent, path: await realPath(sent.path) };
    const journeys = await getCollection();
    const max = event.type === 'page' ? PAGES_MAX : EVENTS_MAX;
    const save = () => journeys.updateOne(
        { _id: new ObjectId(id), ...OPEN, [`events.${max - 1}`]: { $exists: false } },
        { $push: { events: event }, $setOnInsert: { source, started_at: thisHour() } },
        { upsert: true }
    );
    // A full or deleted journey doesn't match, so MongoDB tries to insert its ID
    // again and refuses. So can two first events at once; the retry adds both.
    for (let tries = 0; tries < 2; tries += 1) {
        try {
            await save();
            return;
        } catch (error) {
            if (error?.code !== 11000) throw error;
        }
    }
}

/**
 * Delete a journey, leaving only a marker. With `addMarker`, one is also left
 * for an ID that isn't saved yet, because its first event may be on its way.
 * @returns {Promise<boolean>} false if there was nothing to delete and no
 *          marker was allowed, so the browser must try again later
 */
export async function deleteJourney(id, addMarker) {
    const journeys = await getCollection();
    const { matchedCount } = await journeys.replaceOne(
        { _id: new ObjectId(id) },
        { closed: true, started_at: thisHour() },
        { upsert: addMarker }
    );
    return matchedCount > 0 || addMarker;
}

export const FILTERS = {
    all: {},
    enquiry: { 'events.type': { $in: ENQUIRIES } },
    call: { 'events.type': 'call' },
    whatsapp: { 'events.type': 'whatsapp' },
    started: { 'events.type': 'booking_start' },
    sent: { 'events.type': 'booking_sent' },
};

const hasEvent = (type) => ({ $in: [type, '$events.type'] });
const hasEnquiry = { $gt: [{ $size: { $setIntersection: ['$events.type', ENQUIRIES] } }, 0] };
const countIf = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });

/**
 * One page of journeys, newest first, with totals and the top town pages.
 * The queries run one at a time, because bookings share the same connections.
 */
export async function listJourneys({ filter, days, limit, offset }) {
    const journeys = await getCollection();
    // Only start hours are saved, so this includes all of the first hour.
    const recent = { ...OPEN, started_at: { $gte: new Date(thisHour().getTime() - days * DAY) } };
    const options = { maxTimeMS: QUERY_LIMIT_MS };

    // The same names as FILTERS.
    const [counts] = await journeys.aggregate([
        { $match: recent },
        { $group: {
            _id: null,
            all: { $sum: 1 },
            enquiry: countIf(hasEnquiry),
            call: countIf(hasEvent('call')),
            whatsapp: countIf(hasEvent('whatsapp')),
            started: countIf(hasEvent('booking_start')),
            sent: countIf(hasEvent('booking_sent')),
        } },
    ], options).toArray();
    const towns = await journeys.aggregate([
        { $match: recent },
        { $project: {
            paths: { $setUnion: ['$events.path', []] },   // each page once per visit
            enquiry: hasEnquiry,
        } },
        { $unwind: '$paths' },
        { $match: { paths: /^\/areas\// } },
        { $group: { _id: '$paths', visits: { $sum: 1 }, enquiries: countIf('$enquiry') } },
        { $sort: { enquiries: -1, visits: -1, _id: 1 } },
        { $limit: TOP_TOWNS },
    ], options).toArray();
    const rows = await journeys.find({ ...recent, ...FILTERS[filter] }, options)
        .sort({ started_at: -1, _id: -1 }).skip(offset).limit(limit).toArray();

    return {
        data: rows.map((row) => ({
            id: String(row._id),
            source: row.source,
            started_at: row.started_at,
            // Events can arrive out of order.
            events: [...row.events].sort((a, b) => a.n - b.n).map(({ type, path }) => ({ type, path })),
        })),
        totals: Object.fromEntries(Object.keys(FILTERS).map((name) => [name, counts?.[name] ?? 0])),
        towns: towns.map(({ _id, visits, enquiries }) => ({ path: _id, visits, enquiries })),
    };
}
