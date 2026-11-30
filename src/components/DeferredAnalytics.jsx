"use client";

import { useEffect } from "react";
import { markTrackerLoaded, useTrackingAllowed } from "@/lib/useTrackingAllowed";

// Only loads if the visitor allows it. Even then, it loads the Smartlook
// recorder only after the next real user interaction
// (or a 10s idle fallback for genuinely passive humans). Crawlers never
// agree, so Googlebot never downloads recorder.js. Never loads on admin or
// sign-in pages.
const SMARTLOOK_KEY = "aed7ca16f366541caca55245c4f60e6dd364a9aa";

// Smartlook can be paused but not unloaded; the reload removes it.
let stopped = false;
function stopRecording() {
    stopped = true;
    try { window.smartlook?.("pause"); } catch { /* the reload still follows */ }
}

export default function DeferredAnalytics() {
    const allowed = useTrackingAllowed("recording", stopRecording);

    useEffect(() => {
        if (!allowed) return;
        let loaded = false;
        const load = () => {
            if (loaded) return;
            loaded = true;
            cleanup();
            // Stopped on the booking page, then allowed again there.
            if (stopped) {
                stopped = false;
                window.smartlook?.("resume");
                return;
            }
            markTrackerLoaded("recording");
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
