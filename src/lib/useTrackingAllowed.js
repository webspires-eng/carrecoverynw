"use client";

import { useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { allows } from "@/lib/consent";
import { isPrivatePath } from "@/lib/privatePaths";
import { useConsent } from "@/lib/useConsent";

// Set on window by our own trackers. Their own globals are no use here: a
// browser extension can create those too, and the page would reload forever.
const LOADED_FLAG = "__crnwTrackersLoaded";

/** Call just before adding a purpose's tracking script to the page. */
export function markTrackerLoaded(purpose) {
    window[LOADED_FLAG] = { ...window[LOADED_FLAG], [purpose]: true };
}

/**
 * Whether this page may load the tracker for a purpose: only if the visitor
 * allowed it, and never on a private page.
 *
 * Tracking scripts stay in memory during in-app navigation, so:
 * - a visit that starts on a private page never loads them, even if it later
 *   moves to a public page, because Back would bring it to the private page;
 * - if one is loaded and the visitor reaches a private page or refuses it,
 *   `stop` turns it off as far as it allows, and a full reload removes it.
 *   The booking form waits for the next page, as a reload would empty it.
 *
 * @param {"analytics"|"recording"} purpose
 * @param {() => void} stop  Must be defined outside the component.
 */
export function useTrackingAllowed(purpose, stop) {
    const pathname = usePathname();
    const isPrivate = isPrivatePath(pathname);
    const [startedPublic] = useState(!isPrivate);
    const agreed = allows(useConsent(), purpose);

    useLayoutEffect(() => {
        if ((agreed && !isPrivate) || !window[LOADED_FLAG]?.[purpose]) return;
        stop();
        if (pathname !== "/booking") window.location.reload();
    }, [agreed, isPrivate, pathname, purpose, stop]);

    return startedPublic && !isPrivate && agreed;
}
