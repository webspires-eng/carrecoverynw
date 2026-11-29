import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { indexingOffResult, INDEXING_OFF_MESSAGE } from '@/lib/googleIndexing';
import { getSiteUrl } from '@/lib/siteUrl';
import { adminGuard } from '@/lib/adminSession';

const SITE_URL = getSiteUrl();
const CORE_PAGES = ['/', '/areas', '/about-us', '/contact-us', '/booking'];

// Build the full list of URLs we care about: core pages + all active areas.
async function buildUrlList(db) {
    const areas = await db
        .collection('areas')
        .find({ is_active: true })
        .project({ _id: 0, slug: 1 })
        .toArray();
    const core = CORE_PAGES.map((p) => `${SITE_URL}${p === '/' ? '' : p}`);
    const areaUrls = areas.map((a) => `${SITE_URL}/areas/${a.slug}`);
    return [...core, ...areaUrls];
}

async function getStats(db) {
    const all = await buildUrlList(db);
    const submissions = await db.collection('indexing_submissions').find({}).toArray();
    const byUrl = new Map(submissions.map((s) => [s.url, s]));

    let submitted = 0, failed = 0, pending = 0;
    const items = all.map((url) => {
        const rec = byUrl.get(url);
        if (rec?.status === 'submitted') submitted++;
        else if (rec?.status === 'failed') failed++;
        else pending++;
        return {
            url,
            status: rec?.status || 'pending',
            error: rec?.error || null,
            submitted_at: rec?.submitted_at || null,
            last_attempt_at: rec?.last_attempt_at || null,
            attempts: rec?.attempts || 0,
        };
    });

    return {
        total: all.length,
        submitted,
        failed,
        pending,
        items,
    };
}

/**
 * GET /api/indexing/bulk
 * Returns the past submission history + per-URL detail.
 */
export async function GET(request) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    try {
        const { db } = await connectToDatabase();
        const stats = await getStats(db);
        return NextResponse.json({
            success: true,
            ...stats,
            submissionDisabled: true,
            message: INDEXING_OFF_MESSAGE,
        });
    } catch (e) {
        return NextResponse.json({ success: false, error: e.message }, { status: 500 });
    }
}

/**
 * POST /api/indexing/bulk
 * Submission is off (see lib/googleIndexing.js), so run, retry-failed and
 * reset all do nothing. The last two used to delete records; the history is
 * now kept. The admin screen no longer calls this, but a tab left open might:
 * it shows `error` after a run and `message` after the other two.
 */
export async function POST(request) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    const message = `${INDEXING_OFF_MESSAGE} The submission history has not been changed.`;
    return NextResponse.json(
        { success: false, ...indexingOffResult(), message, error: message },
        { status: 410 }
    );
}
