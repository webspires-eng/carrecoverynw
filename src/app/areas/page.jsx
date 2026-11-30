import { connectToDatabase } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import Link from 'next/link';
import CookieSettingsButton from '@/components/CookieSettingsButton';
import PageSchemaMarkup from '@/components/PageSchemaMarkup';
import { canonicalUrl } from '@/lib/seoSettings';
import { searchRegex } from '@/lib/queryGuards';
import '../../styles/sections/areas-archive.css';

// Fetch all areas
async function getAreas(search = '') {
    try {
        const { db } = await connectToDatabase();
        const filter = { is_active: true };

        const regex = searchRegex(search);
        if (regex) {
            filter.$or = [{ name: regex }, { county: regex }];
        }

        const rows = await db.collection('areas')
            // _id: 0 lets the areas_active_name_cover index answer this
            // without opening the ~18 KB area documents.
            .find(filter, { projection: { _id: 0, slug: 1, name: 1, county: 1, region: 1 } })
            .sort({ name: 1 })
            .toArray();
        return rows;
    } catch (error) {
        console.error('Database error:', error);
        return [];
    }
}

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata() {
    return {
        title: 'Areas We Cover | Car Recovery UK',
        description: 'Find car recovery services across the UK, including Birmingham, Manchester, Sheffield and beyond. Available 24/7.',
        alternates: {
            canonical: await canonicalUrl('/areas'),
        },
    };
}

export default async function AreasArchive({ searchParams }) {
    const params = await searchParams;
    const search = params.q || '';
    const areas = await getAreas(search);
    const settings = await getSettings();

    // Group areas by first letter
    const groupedAreas = areas.reduce((acc, area) => {
        const letter = area.name[0].toUpperCase();
        if (!acc[letter]) acc[letter] = [];
        acc[letter].push(area);
        return acc;
    }, {});

    const letters = Object.keys(groupedAreas).sort();

    return (
        <main className="areas-archive">
            <PageSchemaMarkup pageType="areas" settings={settings} />
            <div className="areas-hero">
                <h1>Areas We Cover</h1>
                <p>24/7 Car Recovery & Emergency Towing Across the United Kingdom</p>

                <form className="areas-search" action="/areas" method="GET">
                    <input
                        type="text"
                        name="q"
                        placeholder="Search your area..."
                        aria-label="Search areas"
                        defaultValue={search}
                    />
                    <button type="submit">Search</button>
                </form>

                <div style={{ textAlign: 'center', marginTop: '18px' }}>
                    <a href="/booking" className="book-now-btn" style={{ display: 'inline-flex' }}>
                        Book Now Online
                    </a>
                </div>
            </div>

            <div className="areas-container">
                <div className="areas-stats">
                    <span>Showing <strong>{areas.length}</strong> areas</span>
                    {search && <span> for "{search}"</span>}
                </div>

                <div className="letter-nav">
                    {letters.map(letter => (
                        <a key={letter} href={`#letter-${letter}`}>{letter}</a>
                    ))}
                </div>

                <div className="areas-list">
                    {letters.map(letter => (
                        <div key={letter} id={`letter-${letter}`} className="letter-group">
                            <h2>{letter}</h2>
                            <div className="areas-grid">
                                {groupedAreas[letter].map(area => (
                                    <Link prefetch={false}
                                        key={area.slug}
                                        href={`/areas/${area.slug}`}
                                        className="area-link"
                                    >
                                        <span className="area-name">{area.name}</span>
                                        {area.county && <span className="area-county">{area.county}</span>}
                                    </Link>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>

                {areas.length === 0 && (
                    <div className="no-results">
                        <p>No areas found for "{search}"</p>
                        <Link prefetch={false} href="/areas">View all areas</Link>
                    </div>
                )}
                <div className="cookie-settings-row"><CookieSettingsButton /></div>
            </div>
        </main>
    );
}
