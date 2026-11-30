"use client";

import { SETTINGS_EVENT } from "@/lib/consent";
import "../styles/sections/consent.css";

/** Opens the cookie choices again, so they're as easy to change as to make. */
export default function CookieSettingsButton() {
    return (
        <button
            type="button"
            className="cookie-settings"
            // Safari doesn't focus a clicked button, so say where focus goes back to.
            onClick={(e) => window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: e.currentTarget }))}
        >
            Cookie settings
        </button>
    );
}
