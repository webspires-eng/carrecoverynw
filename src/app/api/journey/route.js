// Adds an event to a visitor's journey, or deletes it. The browser only calls
// this if the visitor allowed it (see lib/journey.js). Write-only, and the
// replies only show whether a journey exists if a limit is reached, and its ID
// can't be guessed. IP addresses are only used for
// the limits below, and aren't saved.
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp, isJsonRequest, readJsonObject } from '@/lib/requestGuards';
import { parseJourney } from '@/lib/journeyInput';
import { addEvent, deleteJourney, journeyExists } from '@/lib/journeys';

const MAX_BODY_BYTES = 1024;
const TEN_MINUTES = 10 * 60 * 1000;
const REQUEST_LIMIT = { max: 300, windowMs: TEN_MINUTES };
const NEW_LIMIT = { max: 30, windowMs: TEN_MINUTES };
// For everyone together, so fake visits can't fill the disk.
const NEW_TOTAL_LIMIT = { max: 5000, windowMs: 24 * 60 * 60 * 1000 };

const reply = (success, status) => NextResponse.json({ success }, { status });

function mayAdd(ip) {
    return (!ip || checkRateLimit(`journey:new:${ip}`, NEW_LIMIT).ok)
        && checkRateLimit('journey:new', NEW_TOTAL_LIMIT).ok;
}

export async function POST(request) {
    try {
        // Before the limits, so another website can't use up a visitor's.
        if (!isJsonRequest(request)) return reply(false, 415);

        const ip = clientIp(request);
        if (ip && !checkRateLimit(`journey:request:${ip}`, REQUEST_LIMIT).ok) return reply(false, 429);

        const read = await readJsonObject(request, MAX_BODY_BYTES);
        if (!read.ok) return reply(false, read.status);
        const parsed = parseJourney(read.body);
        if (!parsed) return reply(false, 400);

        const allowed = await journeyExists(parsed.id) || mayAdd(ip);
        // Deleting a saved journey always works. The limit is only for markers.
        if (parsed.forget) return (await deleteJourney(parsed.id, allowed)) ? reply(true, 200) : reply(false, 429);
        if (allowed) await addEvent(parsed.id, parsed.event, parsed.source);
        return reply(true, 200);
    } catch (error) {
        console.error('[Journeys] Could not save:', error.message);
        return reply(false, 503);
    }
}
