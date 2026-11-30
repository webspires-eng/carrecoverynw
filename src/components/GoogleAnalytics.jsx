"use client";

import { useEffect } from "react";
import Script from "next/script";
import { markTrackerLoaded, useTrackingAllowed } from "@/lib/useTrackingAllowed";

// GA4 property: cartowingnearme.co.uk (Car Towing Near Me account).
// Only loads if the visitor allows it, and never on admin or sign-in. Unlike the
// Smartlook recorder in DeferredAnalytics, it then loads straight away.
const GA_MEASUREMENT_ID = "G-DBJR98C30K";

function stopAnalytics() {
    window[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
}

export default function GoogleAnalytics() {
    const allowed = useTrackingAllowed("analytics", stopAnalytics);

    useEffect(() => {
        if (!allowed) return;
        // It may have been stopped on the booking page and allowed again there.
        window[`ga-disable-${GA_MEASUREMENT_ID}`] = false;
        markTrackerLoaded("analytics");
    }, [allowed]);

    if (!allowed) return null;

    return (
        <>
            <Script
                src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
                strategy="afterInteractive"
            />
            <Script id="ga4-init" strategy="afterInteractive">
                {`
                    window.dataLayer = window.dataLayer || [];
                    function gtag(){dataLayer.push(arguments);}
                    // Visitors are only asked about statistics, never advertising.
                    gtag('consent', 'default', {
                        analytics_storage: 'granted', ad_storage: 'denied',
                        ad_user_data: 'denied', ad_personalization: 'denied'
                    });
                    gtag('js', new Date());
                    gtag('config', '${GA_MEASUREMENT_ID}');
                `}
            </Script>
        </>
    );
}
