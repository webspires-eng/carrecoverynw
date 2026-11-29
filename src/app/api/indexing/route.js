import { NextResponse } from 'next/server';
import { indexingOffResult, INDEXING_OFF_MESSAGE } from '@/lib/googleIndexing';
import { adminGuard } from '@/lib/adminSession';

/**
 * POST /api/indexing
 * Used to submit URLs to Google's Indexing API. Now only explains that
 * submission is off (see lib/googleIndexing.js). success is false so the
 * admin screen never shows a tick for something that was not sent.
 */
export async function POST(request) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    return NextResponse.json(
        { success: false, error: INDEXING_OFF_MESSAGE, ...indexingOffResult() },
        { status: 410 }
    );
}
