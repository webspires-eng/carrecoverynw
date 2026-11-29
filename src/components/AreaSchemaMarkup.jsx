/**
 * AreaSchemaMarkup: structured data (JSON-LD) for an area page.
 * The content and the rules behind it are in lib/businessSchema.js.
 *
 * FAQ markup comes from area.custom_faqs, so there is no `faqs` prop.
 */
import { buildAreaSchemas, serializeJsonLd } from '@/lib/businessSchema';

export default function AreaSchemaMarkup({ area, settings }) {
    return (
        <>
            {buildAreaSchemas(area, settings).map((schema) => (
                <script
                    key={schema['@type']}
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
                />
            ))}
        </>
    );
}
