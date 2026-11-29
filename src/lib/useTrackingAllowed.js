"use client";

import { useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isPrivatePath } from "@/lib/privatePaths";

// Set on window by our own trackers. Their own globals are no use here: a
// browser extension can create those too, and the page would reload forever.
const LOADED_FLAG = "__crnwTrackersLoaded";

/** Call just before adding a tracking script to the page. */
export function markTrackerLoaded() {
    window[LOADED_FLAG] = true;
}

/**
 * Whether this page may load analytics and session recording.
 *
 * Tracking scripts stay in memory during in-app navigation, so:
 * - a visit that starts on a private page never loads them, even if it later
 *   moves to a public page, because Back would bring it to the private page;
 * - if a visit that did load them reaches a private page, `stop` turns them
 *   off as far as they allow, and a full reload removes them.
 *
 * @param {() => void} stop  Must be defined outside the component.
 */
export function useTrackingAllowed(stop) {
    const isPrivate = isPrivatePath(usePathname());
    const [startedPublic] = useState(!isPrivate);

    useLayoutEffect(() => {
        if (!isPrivate || !window[LOADED_FLAG]) return;
        stop();
        window.location.reload();
    }, [isPrivate, stop]);

    return startedPublic && !isPrivate;
}
