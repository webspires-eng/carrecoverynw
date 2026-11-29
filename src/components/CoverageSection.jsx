import Link from "next/link";
import { buildSubAreasHTML } from "@/lib/slugMatcher";
import "../styles/sections/coverage.css";

export default function CoverageSection({
    location,
    majorRoads,
    nearbyAreas,
    allActiveSlugs = [],
    currentSlug = "",
}) {
    const displayedAreas = (nearbyAreas || []).filter(a => typeof a === 'string' && a.trim());
    const displayedRoads = (majorRoads || []).filter(r => typeof r === 'string' && r.trim());

    const { html: subAreaItems } = buildSubAreasHTML(displayedAreas, allActiveSlugs, currentSlug);

    return (
        <section className="coverage-section">
            <div className="coverage-content">
                <h2>Areas We Cover in <span className="location-name">{location || 'the UK'}</span></h2>
                <p className="coverage-text">
                    We provide 24/7 emergency car recovery and towing services across <span className="location-name">{location || 'the UK'}</span> and surrounding areas.
                    Wherever you&apos;re stranded, call us and we&apos;ll help you arrange recovery.
                </p>

                {subAreaItems.length > 0 && (
                    <div className="priority-areas">
                        {subAreaItems.map((item) => (
                            item.slug ? (
                                <Link prefetch={false}
                                    key={item.name}
                                    href={`/areas/${item.slug}`}
                                    aria-label={`Car recovery service in ${item.name}`}
                                    className="area-tag linked"
                                >
                                    {item.name}
                                </Link>
                            ) : (
                                <span key={item.name} className="area-tag">
                                    {item.name}
                                </span>
                            )
                        ))}
                    </div>
                )}

                {displayedRoads.length > 0 && (
                    <div className="roads-list">
                        <strong>Major Routes:</strong>
                        {displayedRoads.map((road) => (
                            <span key={road} className="road-badge">{road}</span>
                        ))}
                    </div>
                )}

                <div className="stranded-mini-list">
                    <h4>Where you might be stranded:</h4>
                    <div className="stranded-items">
                        <span className="stranded-item">City Centres</span>
                        <span className="stranded-item">Retail Parks</span>
                        <span className="stranded-item">Residential Areas</span>
                        <span className="stranded-item">Motorways</span>
                        <span className="stranded-item">Industrial Estates</span>
                        <span className="stranded-item">Airports & Stations</span>
                    </div>
                </div>

                <div style={{ marginTop: '30px' }}>
                    <p>Not sure if we cover your area? <strong>Call/WhatsApp and we’ll confirm coverage.</strong></p>
                </div>
            </div>
        </section>
    );
}
