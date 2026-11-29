"use client";

import { useCallback, useEffect, useRef } from "react";
import { pickDraft } from "@/lib/bookingInput";

const DRAFT_URL = "/api/bookings/draft";
const TYPING_PAUSE_MS = 1500;

/**
 * Saves the unfinished form in the background once its phone number is valid.
 * Nothing waits for a save and failures are ignored: the next change, or
 * leaving the page, tries again.
 *
 * @param {object} formData
 * @param {() => string} getId  The form's request ID, shared with the booking.
 *        Must not change between renders.
 * @param {() => string[]} [getReplaced]  IDs this form used before. The server
 *        closes their drafts once it saves this one. Also must not change.
 * @returns {{ saveSoon: () => void, pause: () => void, resume: () => void }}
 */
export function useBookingDraft(formData, getId, getReplaced) {
    const draft = useRef({
        data: formData, seq: 0, timer: null, paused: false,
        saved: "",     // last details the server accepted
        trying: "",    // details being saved now
        handedOver: "",   // details given to the browser to send on leaving
    });

    const save = useCallback((leaving) => {
        const state = draft.current;
        clearTimeout(state.timer);
        if (state.paused) return;

        const fields = pickDraft(state.data);
        if (!fields) return;
        const key = JSON.stringify([getId(), fields]);
        if (key === state.saved || key === (leaving ? state.handedOver : state.trying)) return;

        // The server keeps the highest seq, whatever order saves arrive in. This
        // save may get there even if its reply is lost, so nothing sent earlier
        // counts any more, and earlier replies are ignored: changing back to
        // those details must send them again.
        state.saved = state.trying = state.handedOver = "";
        const seq = ++state.seq;
        const body = JSON.stringify({ ...fields, requestId: getId(), seq, replaces: getReplaced?.() });

        // sendBeacon survives the page closing but gives no result, so these
        // details still count as unsaved if the customer comes back.
        if (leaving) {
            try {
                if (navigator.sendBeacon?.(DRAFT_URL, new Blob([body], { type: "application/json" }))) {
                    state.handedOver = key;
                    return;
                }
            } catch { /* fall through to fetch */ }
        }

        state.trying = key;
        fetch(DRAFT_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
        })
            .then((res) => { if (res.ok && state.seq === seq) state.saved = key; })
            .catch(() => {})
            .finally(() => { if (state.seq === seq) state.trying = ""; });
    }, [getId, getReplaced]);

    const saveSoon = useCallback((delay = 0) => {
        clearTimeout(draft.current.timer);
        draft.current.timer = setTimeout(() => save(false), delay);
    }, [save]);

    useEffect(() => {
        draft.current.data = formData;
        saveSoon(TYPING_PAUSE_MS);
    }, [formData, saveSoon]);

    useEffect(() => {
        const state = draft.current;
        const onVisibility = () => {
            if (document.visibilityState === "hidden") {
                save(true);
            } else {
                state.handedOver = "";
                saveSoon(TYPING_PAUSE_MS);
            }
        };
        const onLeave = () => save(true);
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("pagehide", onLeave);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("pagehide", onLeave);
            save(true);   // moved to another page of the site
            clearTimeout(state.timer);
        };
    }, [save, saveSoon]);

    const pause = useCallback(() => {
        draft.current.paused = true;
        clearTimeout(draft.current.timer);
    }, []);
    const resume = useCallback(() => {
        draft.current.paused = false;
        saveSoon(TYPING_PAUSE_MS);
    }, [saveSoon]);

    return { saveSoon, pause, resume };
}
