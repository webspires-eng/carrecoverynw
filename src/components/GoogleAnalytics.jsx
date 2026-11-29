"use client";

import { useEffect } from "react";
import Script from "next/script";
import { markTrackerLoaded, useTrackingAllowed } from "@/lib/useTrackingAllowed";

// GA4 property: cartowingnearme.co.uk (Car Towing Near Me account).
// Unlike the Smartlook recorder in DeferredAnalytics, gtag must run on every
// public visit — gating it behind an interaction would drop the pageview for
// anyone who bounces without clicking or scrolling. Never on admin or sign-in.
const GA_MEASUREMENT_ID = "G-DBJR98C30K";

function stopAnalytics() {
    window[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
}

export default function GoogleAnalytics() {
    const allowed = useTrackingAllowed(stopAnalytics);

    useEffect(() => {
        if (allowed) markTrackerLoaded();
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
                    gtag('js', new Date());
                    gtag('config', '${GA_MEASUREMENT_ID}');
                `}
            </Script>
        </>
    );
}
