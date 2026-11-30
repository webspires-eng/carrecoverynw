// The visitor's choice about optional tracking. Nothing optional may load or be
// stored until it is allowed here.
//
// A choice is a string, so React can compare it: the allowed purposes joined
// with commas, "" when all are refused, or null when there is no choice yet.
import { storeChanged, storeDropSaved, storeGet, storeSet, storeUseSaved } from '@/lib/browserStore';

export const PURPOSES = ['analytics', 'recording', 'journey'];
/** The choice isn't known while the server is rendering. */
export const UNKNOWN = 'unknown';
export const SETTINGS_EVENT = 'crnw-cookie-settings';

const KEY = 'crnw-consent';
const VERSION = 1;   // raise this to ask everyone again, e.g. for a new purpose
const KEEP_MS = 180 * 24 * 60 * 60 * 1000;
const listeners = new Set();

/** Whether a choice allows a purpose. */
export function allows(choice, purpose) {
    return typeof choice === 'string' && choice.split(',').includes(purpose);
}

export function readConsent() {
    if (typeof window === 'undefined') return UNKNOWN;
    try {
        const { v, at, allowed } = JSON.parse(storeGet(KEY));
        const age = Date.now() - at;
        // A date in the future means the clock changed, so ask again.
        if (v !== VERSION || !Array.isArray(allowed) || !(age > -60_000 && age < KEEP_MS)) return null;
        return PURPOSES.filter((purpose) => allowed.includes(purpose)).join(',');
    } catch {
        return null;
    }
}

export function saveConsent(allowed) {
    const saved = storeSet(KEY, JSON.stringify({
        v: VERSION, at: Date.now(), allowed: PURPOSES.filter((purpose) => allowed.includes(purpose)),
    }));
    // An older choice must not come back after a reload. It asks again instead.
    if (!saved) storeDropSaved(KEY);
    for (const listener of listeners) listener();
}

/** Calls `listener` when the choice changes, in this tab or another one. */
export function subscribeConsent(listener) {
    const onStorage = ({ key }) => {
        if (key !== KEY && key !== null) return;
        storeChanged(KEY);
        listener();
    };
    // Back or Forward can restore a page that missed a change. A saved choice is
    // always newer than one this page couldn't save (see saveConsent).
    const onPageShow = ({ persisted }) => {
        if (!persisted) return;
        storeUseSaved(KEY);
        listener();
    };
    listeners.add(listener);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', onStorage);
        window.removeEventListener('pageshow', onPageShow);
    };
}

// What each tracker leaves in the browser. Smartlook's are listed at
// https://help.smartlook.com/docs/cookies-smartlook
const LEFTOVERS = {
    analytics: /^_ga($|_)|^_gid$|^_gat|^_gcl_/,
    recording: /^SL_[CL]_|^SMARTLOOK_/,
};

/** Remove what refused trackers stored, including before we asked. */
export function clearRefused(choice) {
    const patterns = Object.keys(LEFTOVERS).filter((purpose) => !allows(choice, purpose)).map((p) => LEFTOVERS[p]);
    const refused = (name) => patterns.some((pattern) => pattern.test(name));

    try {
        // A cookie is only removed if the domain matches the one it was set on.
        const parts = window.location.hostname.split('.');
        const domains = parts.slice(0, -1).map((_, i) => `; domain=${parts.slice(i).join('.')}`);
        for (const cookie of document.cookie.split(';')) {
            const name = cookie.split('=')[0].trim();
            if (!refused(name)) continue;
            for (const domain of ['', ...domains]) document.cookie = `${name}=; path=/; max-age=0${domain}`;
        }
    } catch { /* cookies are blocked */ }

    for (const area of ['localStorage', 'sessionStorage']) {
        try {
            for (const name of Object.keys(window[area])) if (refused(name)) window[area].removeItem(name);
        } catch { /* storage is blocked */ }
    }
}
