/**
 * PageSchemaMarkup: structured data (JSON-LD) for the non-area pages.
 * The content and the rules behind it are in lib/businessSchema.js.
 *
 * Props:
 *   pageType: 'home' | 'about' | 'contact' | 'areas' | 'privacy' | 'terms'
 *   settings: site settings (business_name, phone, favicon)
 */
import { buildPageSchemas, serializeJsonLd } from '@/lib/businessSchema';

export default function PageSchemaMarkup({ pageType, settings }) {
    return (
        <>
            {buildPageSchemas(pageType, settings).map((schema) => (
                <script
                    key={schema['@type']}
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
                />
            ))}
        </>
    );
}
