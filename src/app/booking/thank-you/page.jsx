import ThankYouClient from "./ThankYouClient";
import Footer from "@/components/Footer";
import { canonicalUrl } from "@/lib/seoSettings";

export async function generateMetadata() {
    return {
        // Without its own canonical it would use /booking's, from the layout.
        alternates: { canonical: await canonicalUrl("/booking/thank-you") },
        // next.config.ts also sends this as a header.
        robots: { index: false, follow: true },
    };
}

// Server shell: the interactive page lives in ThankYouClient (client component),
// while Footer stays a server component so its code and the settings fetch
// never ship in the client JS bundle.
export default function Page() {
    return (
        <>
            <ThankYouClient />
            <Footer />
        </>
    );
}
