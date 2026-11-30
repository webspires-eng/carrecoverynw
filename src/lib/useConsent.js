"use client";

import { useSyncExternalStore } from "react";
import { readConsent, subscribeConsent, UNKNOWN } from "@/lib/consent";

/** The visitor's current choice. See lib/consent.js. */
export function useConsent() {
    return useSyncExternalStore(subscribeConsent, readConsent, () => UNKNOWN);
}
