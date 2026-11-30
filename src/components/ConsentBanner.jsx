"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { allows, clearRefused, PURPOSES, saveConsent, SETTINGS_EVENT, UNKNOWN } from "@/lib/consent";
import { isPrivatePath } from "@/lib/privatePaths";
import { useConsent } from "@/lib/useConsent";
import "../styles/sections/consent.css";

const DETAILS = {
    analytics: {
        name: "Visit statistics",
        text: "Google Analytics measures visits and pages viewed. Its cookies can last up to 2 years.",
    },
    recording: {
        name: "Visit recordings",
        text: "Smartlook records how you move, tap and scroll. We set it to hide the booking form. Its cookies last 13 months.",
    },
    journey: {
        name: "Visit history",
        text: "We record the pages you view, Call and WhatsApp taps, and booking steps, but not what you type. It’s deleted after 30 days.",
    },
};

/**
 * Asks before any optional tracking. It doesn't block the page: people who need
 * help can call or book without answering. It would cover part of the booking
 * form, so there it only opens from Cookie settings.
 */
export default function ConsentBanner() {
    const pathname = usePathname();
    const choice = useConsent();
    const [reopened, setReopened] = useState(0);   // times opened from Cookie settings since it was last closed
    const [picked, setPicked] = useState(null);   // purposes ticked under "Choose", or null if closed
    const box = useRef(null);
    const heading = useRef(null);
    const opener = useRef(null);

    // Moving to another page closes it, so it can't follow someone to the form.
    const [lastPath, setLastPath] = useState(pathname);
    if (pathname !== lastPath) {
        setLastPath(pathname);
        setReopened(0);
        setPicked(null);
    }

    const asking = choice === null && pathname !== "/booking";
    const shown = !isPrivatePath(pathname) && choice !== UNKNOWN && (asking || reopened > 0);

    useEffect(() => {
        if (choice !== UNKNOWN) clearRefused(choice);
    }, [choice]);

    useEffect(() => {
        const open = ({ detail }) => {
            opener.current = detail;
            setPicked(null);
            setReopened((times) => times + 1);
        };
        window.addEventListener(SETTINGS_EVENT, open);
        return () => window.removeEventListener(SETTINGS_EVENT, open);
    }, []);

    useEffect(() => {
        if (reopened > 0) heading.current?.focus();
    }, [reopened]);

    // Leave room below the page, and move the floating buttons above the box.
    useEffect(() => {
        if (!shown || !box.current) return;
        const root = document.documentElement;
        const measure = () => root.style.setProperty("--consent-space", `${box.current ? window.innerHeight - box.current.getBoundingClientRect().top : 0}px`);
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
        observer?.observe(box.current);
        measure();
        return () => {
            observer?.disconnect();
            root.style.removeProperty("--consent-space");
        };
    }, [shown]);

    if (!shown) return null;

    const close = () => {
        setReopened(0);
        setPicked(null);
        opener.current?.focus?.();
        opener.current = null;
    };
    const save = (allowed) => {
        saveConsent(allowed);
        close();
    };
    const toggle = (purpose) => setPicked((now) => (
        now.includes(purpose) ? now.filter((other) => other !== purpose) : [...now, purpose]
    ));

    return (
        <section ref={box} className="consent" aria-labelledby="consent-title">
            <div className="consent-head">
                <h2 id="consent-title" ref={heading} tabIndex={-1}>Cookies and privacy</h2>
                {!asking && (
                    <button type="button" className="consent-close" onClick={close} aria-label="Close cookie settings">
                        <X size={20} aria-hidden="true" />
                    </button>
                )}
            </div>
            <p>
                Can we use Google Analytics, record your visit with Smartlook, and save the pages and buttons you use?
                This helps us improve the site. These stay off unless you allow them, and you can call or book either way.{" "}
                <Link prefetch={false} href="/privacy-policy">Privacy Policy</Link>
            </p>

            {picked && (
                <div className="consent-options">
                    {PURPOSES.map((purpose) => (
                        <label key={purpose}>
                            <input type="checkbox" checked={picked.includes(purpose)} onChange={() => toggle(purpose)} />
                            <span><strong>{DETAILS[purpose].name}</strong> {DETAILS[purpose].text}</span>
                        </label>
                    ))}
                </div>
            )}

            <div className="consent-actions">
                <button type="button" className="consent-btn" onClick={() => save([])}>Reject all</button>
                <button type="button" className="consent-btn" onClick={() => save(PURPOSES)}>Accept all</button>
                {picked ? (
                    <button type="button" className="consent-choose" onClick={() => save(picked)}>Save my choices</button>
                ) : (
                    <button
                        type="button"
                        className="consent-choose"
                        onClick={() => {
                            setPicked(PURPOSES.filter((purpose) => allows(choice, purpose)));
                            heading.current?.focus();   // this button is replaced
                        }}
                    >
                        Choose
                    </button>
                )}
            </div>
        </section>
    );
}
