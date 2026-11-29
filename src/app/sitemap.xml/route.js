import { connectToDatabase } from '@/lib/db';
import { REDIRECTED_AREA_SLUGS } from '@/lib/areaRedirects';
import { getCanonicalBaseUrl } from '@/lib/seoSettings';
import { buildSitemapXml } from '@/lib/siteUrl';

// Cached, NOT force-dynamic: crawlers fetch this often, so it must not query
// the database every time. It is rebuilt at most once a day, and the publish
// pipeline calls revalidatePath('/sitemap.xml') when an area is published.
export const revalidate = 86400;

export async function GET() {
    // Same base as the pages' canonical tags, so both always agree.
    const baseUrl = await getCanonicalBaseUrl();

    // No try/catch on purpose. If the database is down, an error is better
    // than caching a sitemap with every area missing: Next keeps serving the
    // last good copy after a failed timed refresh.
    const { db } = await connectToDatabase();
    // Only canonical, indexable pages: active areas not flagged noindex or redirected.
    const areas = await db.collection('areas')
        .find(
            { is_active: true, noindex: { $ne: true }, slug: { $nin: REDIRECTED_AREA_SLUGS } },
            { projection: { _id: 0, slug: 1, updated_at: 1, created_at: 1, text_updated_on: 1 } }
        )
        .toArray();

    return new Response(buildSitemapXml(baseUrl, areas), {
        headers: {
            'Content-Type': 'application/xml',
            'Cache-Control': 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800',
        },
    });
}
