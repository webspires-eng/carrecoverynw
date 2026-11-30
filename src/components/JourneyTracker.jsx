"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { allows, UNKNOWN } from "@/lib/consent";
import { forgetJourney, sendForgets, trackJourney } from "@/lib/journey";
import { useConsent } from "@/lib/useConsent";

function eventFor(href) {
    if (href.startsWith("tel:")) return "call";
    return /^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(href) ? "whatsapp" : null;
}

/** Records pages viewed and Call or WhatsApp taps, if the visitor allows it. */
export default function JourneyTracker() {
    const pathname = usePathname();
    const choice = useConsent();
    const agreed = allows(choice, "journey");

    useEffect(() => {
        if (choice === UNKNOWN) return;
        if (agreed) sendForgets();
        else forgetJourney();
    }, [choice, agreed]);

    useEffect(() => {
        if (!agreed) return;
        // A tab in the background isn't being viewed. This also stops it from
        // starting a second visit when another tab allows visit history.
        const view = () => { if (document.visibilityState === "visible") trackJourney("page", pathname); };
        view();
        document.addEventListener("visibilitychange", view);
        return () => document.removeEventListener("visibilitychange", view);
    }, [agreed, pathname]);

    useEffect(() => {
        if (!agreed) return;
        const onClick = (e) => {
            const type = eventFor(e.target.closest?.("a")?.getAttribute("href") ?? "");
            if (type) trackJourney(type);
        };
        // Capture, so it still runs if a link's own handler stops the event.
        document.addEventListener("click", onClick, true);
        return () => document.removeEventListener("click", onClick, true);
    }, [agreed]);

    return null;
}
