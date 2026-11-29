"use client";

import { useEffect } from "react";
import { markTrackerLoaded, useTrackingAllowed } from "@/lib/useTrackingAllowed";

// Loads the Smartlook recorder only after the first real user interaction
// (or a 10s idle fallback for genuinely passive humans). Crawlers never
// interact, so Googlebot no longer downloads recorder.js on every page —
// real-visitor recording behaviour is unchanged apart from missing the first
// second or two of the session. Never loads on admin or sign-in pages.
const SMARTLOOK_KEY = "aed7ca16f366541caca55245c4f60e6dd364a9aa";

// Smartlook can be paused but not unloaded; the reload removes it.
function stopRecording() {
    try { window.smartlook?.("pause"); } catch { /* the reload still follows */ }
}

export default function DeferredAnalytics() {
    const allowed = useTrackingAllowed(stopRecording);

    useEffect(() => {
        if (!allowed) return;
        let loaded = false;
        const load = () => {
            if (loaded) return;
            loaded = true;
            cleanup();
            markTrackerLoaded();
            window.smartlook || (function (d) {
                var o = (window.smartlook = function () { o.api.push(arguments); }),
                    h = d.getElementsByTagName("head")[0];
                var c = d.createElement("script");
                o.api = [];
                c.async = true;
                c.type = "text/javascript";
                c.charset = "utf-8";
                c.src = "https://web-sdk.smartlook.com/recorder.js";
                h.appendChild(c);
            })(document);
            window.smartlook("init", SMARTLOOK_KEY, { region: "eu" });
        };

        const events = ["pointerdown", "keydown", "touchstart", "scroll"];
        const cleanup = () => events.forEach((e) => window.removeEventListener(e, load));
        events.forEach((e) => window.addEventListener(e, load, { once: true, passive: true }));
        const idleTimer = setTimeout(load, 10000);

        return () => { cleanup(); clearTimeout(idleTimer); };
    }, [allowed]);

    return null;
}
