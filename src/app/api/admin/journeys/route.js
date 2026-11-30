import { NextResponse } from 'next/server';
import { adminGuard } from '@/lib/adminSession';
import { clampInt, parsePaging } from '@/lib/queryGuards';
import { FILTERS, KEEP_DAYS, listJourneys } from '@/lib/journeys';

export const dynamic = 'force-dynamic';   // never cache visitor data

// GET ?days=&filter=&page=&limit=
export async function GET(request) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    try {
        const { searchParams } = new URL(request.url);
        const { page, limit, offset } = parsePaging(searchParams, { defaultLimit: 25, maxLimit: 100 });
        const days = clampInt(searchParams.get('days'), { min: 1, max: KEEP_DAYS, fallback: KEEP_DAYS });
        const asked = searchParams.get('filter');
        const filter = Object.hasOwn(FILTERS, asked) ? asked : 'all';

        const result = await listJourneys({ filter, days, limit, offset });
        const totalPages = Math.max(1, Math.ceil(result.totals[filter] / limit));
        return NextResponse.json({ success: true, ...result, pagination: { page, totalPages } });
    } catch (error) {
        console.error('[Journeys] Could not load:', error.message);
        return NextResponse.json({ success: false, error: 'Could not load customer journeys.' }, { status: 500 });
    }
}
