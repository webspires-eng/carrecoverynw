// Records a visit, only while the visitor allows it. Nothing waits for this and
// it never throws, so it can't get in the way of a call or a booking.
import { allows, readConsent } from '@/lib/consent';
import { storeGet, storeKeys, storeRemove, storeSet } from '@/lib/browserStore';
import { cleanPath, newJourneyId, OTHER_PAGE, sourceFrom, townIn } from '@/lib/journeyInput';
import { isPrivatePath } from '@/lib/privatePaths';

const URL_PATH = '/api/journey';
const KEY = 'crnw-journey';
// One record for each visit, so two tabs can't overwrite each other's. Each is
// kept for longer than the server keeps the visit, or until it has deleted it.
const VISIT_PREFIX = 'crnw-visit-';
const VISIT_KEEP_MS = 31 * 24 * 60 * 60 * 1000;
const IDLE_MS = 30 * 60 * 1000;             // a longer gap starts a new visit
const LONGEST_MS = 12 * 60 * 60 * 1000;

let sourceUsed = false;   // how this page was reached only describes one visit

function readJson(key) {
    try { return JSON.parse(storeGet(key)); } catch { return null; }
}

function post(body) {
    return fetch(URL_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true,   // still sent if the page closes or a call starts
    });
}

/** Only real town pages are marked, so text in a made-up address is never sent. */
function pageAt(path) {
    const page = cleanPath(path);
    const town = townIn(page);
    return !town || document.querySelector(`[data-town="${town}"]`) ? page : OTHER_PAGE;
}

/**
 * Add one event to this visit. Seeing the same page again straight away, such
 * as after a reload, isn't added twice.
 * @returns {boolean} false if it isn't allowed, or couldn't be deleted later
 */
export function trackJourney(type, path) {
    try {
        if (typeof window === 'undefined') return false;
        const here = path ?? window.location.pathname;
        if (isPrivatePath(here) || !allows(readConsent(), 'journey')) return false;

        const now = Date.now();
        let visit = readJson(KEY);
        const current = visit?.id && now - visit.at < IDLE_MS && now - visit.started < LONGEST_MS
            && now >= visit.started;
        if (!current) {
            const source = sourceUsed ? 'direct'
                : sourceFrom(document.referrer, window.location.search, window.location.hostname);
            visit = { id: newJourneyId(), started: now, n: 0, page: '', source };
            // Nothing is sent unless this is saved first, or it couldn't be deleted.
            const record = VISIT_PREFIX + visit.id;
            if (!storeSet(record, JSON.stringify({ at: now }))) {
                storeRemove(record);
                return false;
            }
        }
        sourceUsed = true;

        const page = pageAt(here);
        const repeat = type === 'page' && visit.page === page;
        visit = { ...visit, at: now, n: visit.n + (repeat ? 0 : 1), page: type === 'page' ? page : visit.page };
        storeSet(KEY, JSON.stringify(visit));
        if (!repeat) post({ id: visit.id, type, path: page, n: visit.n, source: visit.source }).catch(() => {});
        return true;
    } catch {
        return false;
    }
}

/** Ask the server to delete any withdrawn visits it hasn't confirmed. */
export function sendForgets() {
    for (const key of storeKeys(VISIT_PREFIX)) {
        const visit = readJson(key);
        if (!(Date.now() - visit?.at < VISIT_KEEP_MS)) {
            storeRemove(key);   // the server has deleted it by now
        } else if (visit.forget) {
            // Without a clear answer, it's tried again on the next page load.
            try {
                post({ id: key.slice(VISIT_PREFIX.length), forget: true })
                    .then((res) => { if (res.ok || res.status === 400) storeRemove(key); })
                    .catch(() => {});
            } catch { /* fetch itself is blocked */ }
        }
    }
}

/** The visitor doesn't allow it: delete this browser's visits, here and on the server. */
export function forgetJourney() {
    storeRemove(KEY);
    for (const key of storeKeys(VISIT_PREFIX)) {
        storeSet(key, JSON.stringify({ ...readJson(key), forget: true }));
    }
    sendForgets();
}
