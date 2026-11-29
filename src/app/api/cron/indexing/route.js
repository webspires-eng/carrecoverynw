// The server's weekly cron still calls this endpoint. Submission to Google's
// Indexing API is off (see lib/googleIndexing.js), so an authorised call gets
// a normal success reply and nothing is sent or written.
import { NextResponse } from 'next/server';
import { indexingOffResult } from '@/lib/googleIndexing';

export const dynamic = 'force-dynamic';

export async function GET(request) {
    // Same check as before: the caller must send the matching secret.
    const secret = process.env.CRON_SECRET;
    if (secret) {
        const auth = request.headers.get('authorization');
        if (auth !== `Bearer ${secret}`) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }
    }

    return NextResponse.json({ success: true, ...indexingOffResult() });
}
