import { unstable_cache } from 'next/cache';
import { connectToDatabase } from '@/lib/db';
import { REDIRECTED_AREA_SLUGS } from '@/lib/areaRedirects';

// Reading this lets Next rebuild the current page after one second instead of
// keeping it. That is the shortest time allowed: Next answers with an error if
// a prebuilt page turns off caching while the site is running. A page that is
// rendered for every visit is not saved, so this does nothing there.
const keepPageBriefly = unstable_cache(
    async () => null,
    ['area-list-unavailable'],
    { revalidate: 1 }
);

/**
 * Read a list of areas for a page that Next saves, or get [] if the read fails.
 *
 * Use this instead of a try/catch. These pages have no time limit, so one
 * failed read could save an empty list until the next publish or deploy. Call
 * it outside unstable_cache, or the empty list would be cached there instead.
 *
 * Next shows a saved copy without reading anything. These pages are normally
 * rendered only when there isn't one, such as after a publish, and throwing
 * then would show visitors an error page.
 */
export async function readAreaList(read) {
    try {
        return await read();
    } catch (error) {
        // Fail the build, or it would ship pages with missing links.
        if (process.env.NEXT_PHASE === 'phase-production-build') throw error;
        console.error('Failed to load areas:', error);
        // While the site is running, show the rest of the page, and rebuild it
        // once the database works again.
        await keepPageBriefly();
        return [];
    }
}

async function fetchAllActiveSlugs() {
    const { db } = await connectToDatabase();
    const rows = await db.collection('areas')
        .find({ is_active: true }, { projection: { slug: 1, _id: 0 } })
        .toArray();
    return rows.map((r) => r.slug).filter(Boolean);
}

// revalidate: false — never time-expire. Consumed by area pages during render,
// so a numeric revalidate here would force their effective ISR revalidate down
// and drive ISR writes. Invalidated on demand via revalidateTag('areas') when an
// area is published (see publishPipeline / api/admin/revalidate-all).
const readActiveSlugs = unstable_cache(
    fetchAllActiveSlugs,
    ['all-active-area-slugs'],
    { revalidate: false, tags: ['areas'] }
);

// Errors are handled outside the cache, so a failed read is never stored there.
// Filtered outside the cache, so a list cached before an area was replaced
// can't bring its old slug back.
export async function getAllActiveSlugs() {
    const slugs = await readAreaList(readActiveSlugs);
    return slugs.filter((slug) => !REDIRECTED_AREA_SLUGS.includes(slug));
}
