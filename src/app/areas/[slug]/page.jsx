import { connectToDatabase } from '@/lib/db';
import { getServices } from "@/lib/services";
import { getRecoveries } from "@/lib/recoveries";
import { getSettings } from "@/lib/settings";
import { getAllActiveSlugs } from "@/lib/areas";
import { notFound } from 'next/navigation';
import HeroSection from "@/components/HeroSection";
import LocalKnowledgeSection from "@/components/LocalKnowledgeSection";
import ImmediateHelpSection from "@/components/ImmediateHelpSection";
import StepsSection from "@/components/StepsSection";
import ServicesSection from "@/components/ServicesSection";
import CoverageSection from "@/components/CoverageSection";
import NearbyAreasSection from "@/components/NearbyAreasSection";
import MapSection from "@/components/MapSection";
import AreaSchemaMarkup from "@/components/AreaSchemaMarkup";
import TestimonialsSection from "@/components/TestimonialsSection";
import WhyChooseUsSection from "@/components/WhyChooseUsSection";
import ServiceBoundaries from "@/components/ServiceBoundaries";
import PricingSection from "@/components/PricingSection";
import RealRecoveriesSection from "@/components/RealRecoveriesSection";
import DamageFreeSection from "@/components/DamageFreeSection";
import SafetySection from "@/components/SafetySection";
import FAQSection from "@/components/FAQSection";
import ExtraContentSection from "@/components/ExtraContentSection";
import FinalCTASection from "@/components/FinalCTASection";
import Footer from "@/components/Footer";
import { parseStoredList } from '@/lib/businessSchema';
import { getSiteUrl } from '@/lib/siteUrl';
import { canonicalUrl } from '@/lib/seoSettings';

// Fetch area data from database
async function getAreaBySlug(slug) {
    try {
        // Cheap guard before any DB work: unknown slugs (bot/scraper junk like
        // /areas/wp-admin) must not reach a full render. Without this every junk
        // URL rendered on demand and was written to the ISR cache, which is what
        // pushed ISR Writes over the plan limit. getAllActiveSlugs is
        // unstable_cache'd with tag 'areas', so this costs nothing per request
        // and is invalidated the moment an area is published.
        const activeSlugs = await getAllActiveSlugs();
        if (activeSlugs.length > 0 && !activeSlugs.includes(slug)) {
            return null;
        }

        const { db } = await connectToDatabase();
        const area = await db.collection('areas').findOne({ slug, is_active: true });
        if (area) {
            area._id = area._id.toString();
        }
        return area || null;
    } catch (error) {
        // Rethrow rather than returning null: a transient DB failure during
        // static generation must fail the build, not silently prerender this
        // slug as a 404 page that then deploys.
        console.error('Database error for slug', slug, error);
        throw error;
    }
}

// Generate static params for all active areas (for static generation)
export async function generateStaticParams() {
    // Deliberately NOT wrapped in try/catch. Swallowing a DB error here returns
    // an empty param list, which "succeeds" the build and ships a deploy with
    // zero prerendered area pages — every one of the ~674 URLs then falls
    // through to on-demand rendering, generating an ISR write and a full origin
    // render per request. That failure mode is invisible in the build log and
    // is exactly how a plan's ISR/transfer limits get blown overnight.
    // A DB outage at build time must fail the build loudly instead, matching
    // the same reasoning in getAreaBySlug() above.
    const { db } = await connectToDatabase();
    const rows = await db.collection('areas')
        .find({ is_active: true }, { projection: { _id: 0, slug: 1 } })
        .toArray();
    return rows.map((row) => ({
        slug: row.slug,
    }));
}

// Generate metadata for each area page
export async function generateMetadata({ params }) {
    const { slug } = await params;
    const area = await getAreaBySlug(slug);

    if (!area) {
        return {
            title: 'Area Not Found | Car Recovery UK',
        };
    }

    const baseUrl = getSiteUrl();
    const canonical = await canonicalUrl(`/areas/${slug}`);

    // Google shows about 60 characters of a title. The brand suffix is added
    // only when the whole title still fits, so the town and service stay visible.
    const BRAND_SUFFIX = "| Car Recovery UK";
    const TITLE_MAX = 60;
    const rawTitle = area.meta_title?.trim() || `24/7 Car Recovery in ${area.name}`;
    const branded = `${rawTitle} ${BRAND_SUFFIX}`;
    const fullTitle = rawTitle.toLowerCase().includes("car recovery uk") || branded.length > TITLE_MAX
        ? rawTitle
        : branded;
    const description = area.meta_description
        || `24/7 car recovery in ${area.name}. Emergency breakdown assistance, towing, and vehicle transport across ${area.name} and surrounding areas.`;

    return {
        title: fullTitle,
        description: description,
        alternates: {
            canonical: canonical,
        },
        // Thin pages can be excluded from the index (but still crawled/followed)
        // by setting noindex: true on the area doc — see scripts/set-noindex.mjs.
        ...(area.noindex ? { robots: { index: false, follow: true } } : {}),
        openGraph: {
            title: fullTitle,
            description: description,
            url: canonical,
            siteName: "Car Recovery UK",
            images: [
                {
                    url: `/api/og?city=${encodeURIComponent(area.name)}`,
                    width: 1200,
                    height: 630,
                    alt: `Car Recovery in ${area.name}`
                },
            ],
            locale: 'en_GB',
            type: 'article',
        },
        twitter: {
            card: 'summary_large_image',
            title: fullTitle,
            description: description,
            images: [`/api/og?city=${encodeURIComponent(area.name)}`],
        },
    };
}

export default async function AreaPage({ params }) {
    const { slug } = await params;
    const [area, services, recoveries, settings, allActiveSlugs] = await Promise.all([
        getAreaBySlug(slug),
        getServices(),
        getRecoveries(),
        getSettings(),
        getAllActiveSlugs(),
    ]);

    if (!area) {
        notFound();
    }

    const location = area.name;

    const majorRoads = parseStoredList(area.major_roads);
    const nearbyAreas = parseStoredList(area.nearby_areas);
    const customFaqs = parseStoredList(area.custom_faqs);

    // Prioritize area-specific services and recoveries if they exist
    const customServices = parseStoredList(area.custom_services);
    const displayServices = customServices.length > 0 ? customServices : services;

    const customRecoveries = parseStoredList(area.custom_recoveries);
    const displayRecoveries = customRecoveries.length > 0 ? customRecoveries : recoveries;

    return (
        // data-town marks a real town page (see lib/journey.js).
        <main data-town={area.slug}>
            {/* Schema Markup — all structured data for this area page */}
            <AreaSchemaMarkup area={area} settings={settings} />

            {/* 1. HERO + CTAs + Trust strip — unique per-city H1 + intro when set */}
            <HeroSection
                location={location}
                title={area.h1_title || ""}
                intro={area.intro_text || ""}
            />

            {/* 2. Broken Down Now? - Emergency micro-section */}
            <ImmediateHelpSection settings={settings} />

            {/* 3. Get Your Car Recovered in 3 Easy Steps */}
            <StepsSection settings={settings} />

            {/* 4. Services - What we do */}
            <ServicesSection location={location} majorRoads={majorRoads} services={displayServices} />

            {/* 5. Areas We Cover */}
            <CoverageSection
                location={location}
                majorRoads={majorRoads}
                nearbyAreas={nearbyAreas}
                allActiveSlugs={allActiveSlugs}
                currentSlug={slug}
            />

            {/* 5b. Auto-linked nearest neighbours (computed at publish time) */}
            <NearbyAreasSection
                currentSlug={slug}
                currentName={area.name}
                nearbyAreasSlugs={Array.isArray(area.nearby_areas_slugs) ? area.nearby_areas_slugs : []}
            />

            {/* 5c. Genuinely local knowledge (postcodes, landmarks, unique copy).
                Renders nothing until the fields are filled via the content worksheet. */}
            <LocalKnowledgeSection
                location={location}
                postcodeDistricts={Array.isArray(area.postcode_districts) ? area.postcode_districts : []}
                landmarks={Array.isArray(area.local_landmarks) ? area.local_landmarks : []}
                localNotes={area.local_notes || ""}
            />

            {/* 6. Service area map */}
            <MapSection location={location} settings={settings} />

            {/* 7. Google rating */}
            <TestimonialsSection location={location} />

            {/* 8. Why Choose Us */}
            <WhyChooseUsSection settings={settings} />

            {/* 9. Before We Dispatch - Service Boundaries */}
            <ServiceBoundaries />

            {/* 10. Transparent Pricing */}
            <PricingSection settings={settings} />

            {/* 11. Examples of jobs we handle */}
            <RealRecoveriesSection location={location} majorRoads={majorRoads} recoveries={displayRecoveries} />

            {/* 11.5 Custom Extra Content */}
            <ExtraContentSection content={area.bottom_content} location={location} majorRoads={majorRoads} />

            {/* 12. How we help protect your vehicle */}
            <DamageFreeSection />

            {/* 13. Safety Guide */}
            <SafetySection />

            {/* 14. FAQs */}
            <FAQSection customFaqs={customFaqs} location={location} majorRoads={majorRoads} />

            {/* 15. Final CTA */}
            <FinalCTASection location={location} settings={settings} />

            <Footer settings={settings} />
        </main>
    );
}

// Fully static: area content (town name, phone, copy) only changes on a code
// edit + redeploy, so there is NO time-based ISR. Each page is rebuilt only at
// deploy time. For content edits without a deploy, call
// revalidatePath('/areas/<slug>') on demand (see /api/admin/revalidate-all).
export const revalidate = false;

// Slugs not pre-built at deploy time (e.g. areas added after the last build)
// are rendered on-demand then cached — the admin publish pipeline depends on
// this, so it must stay true. Junk URLs are cheap because getAreaBySlug()
// rejects any slug absent from the cached active-slug list before rendering.
export const dynamicParams = true;
