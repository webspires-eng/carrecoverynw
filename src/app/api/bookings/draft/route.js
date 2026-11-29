// Saves an unfinished booking from the public form. Write-only: nothing here
// returns a draft, and the reply is the same whether or not it was saved, so an
// ID can't be used to find anything out.
import { NextResponse, after } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp, isJsonRequest, readJsonObject } from '@/lib/requestGuards';
import { isRequestId, parseDraft, readReplaces } from '@/lib/bookingInput';
import { deleteOldDrafts, isNewDraft, saveDraft } from '@/lib/bookingDrafts';

const MAX_BODY_BYTES = 32 * 1024;

// Per IP, separate from booking limits so drafts can never block a booking.
// One form saves many times, so saves and new drafts are counted separately.
const SAVE_LIMIT = { max: 600, windowMs: 10 * 60 * 1000 };
const NEW_LIMIT = { max: 30, windowMs: 10 * 60 * 1000 };

const reply = (success, status, headers = {}) => NextResponse.json({ success }, { status, headers });

export async function POST(request) {
    try {
        // Before the limits, so another website can't use up a customer's.
        if (!isJsonRequest(request)) return reply(false, 415);

        const ip = clientIp(request);
        if (ip) {
            const limit = checkRateLimit(`draft:save:${ip}`, SAVE_LIMIT);
            if (!limit.ok) return reply(false, 429, { 'Retry-After': String(limit.retryAfter) });
        }

        const read = await readJsonObject(request, MAX_BODY_BYTES);
        if (!read.ok) return reply(false, read.status);

        const { requestId, seq } = read.body;
        const parsed = parseDraft(read.body);
        if (!parsed.ok || !isRequestId(requestId) || !Number.isInteger(seq) || seq < 1 || seq > 100_000) {
            return reply(false, 400);
        }

        if (ip && await isNewDraft(requestId)) {
            const limit = checkRateLimit(`draft:new:${ip}`, NEW_LIMIT);
            if (!limit.ok) return reply(false, 429, { 'Retry-After': String(limit.retryAfter) });
        }

        // Closing an ID that has no draft adds a marker, so those have a limit
        // too. Past it they are left out, and the draft is still saved.
        const replaces = [];
        for (const old of readReplaces(read.body.replaces, requestId)) {
            if (!ip || !(await isNewDraft(old)) || checkRateLimit(`draft:replace:${ip}`, NEW_LIMIT).ok) replaces.push(old);
        }

        await saveDraft(requestId, seq, parsed.draft, replaces);
        after(deleteOldDrafts);
        return reply(true, 200);
    } catch (error) {
        console.error('Draft save error:', error);
        return reply(false, 503);
    }
}
