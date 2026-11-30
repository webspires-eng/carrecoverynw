"use client";

import { useEffect, useState } from "react";
import {
    CalendarCheck, ChevronRight, Eye, Globe, MessageCircle, MousePointerClick, Phone, RefreshCw, Route,
} from "lucide-react";
import { ENQUIRIES, EVENTS, pageName, SOURCES } from "@/lib/journeyInput";
import "../../../styles/admin-journeys.css";

const TOTALS = [
    { key: "all", label: "Visits", Icon: Eye },
    { key: "enquiry", label: "Visits with an enquiry", Icon: MousePointerClick },
    { key: "call", label: "Tapped Call", Icon: Phone },
    { key: "whatsapp", label: "Tapped WhatsApp", Icon: MessageCircle },
    { key: "started", label: "Started booking", Icon: Route },
    { key: "sent", label: "Sent booking", Icon: CalendarCheck },
];
const PERIODS = [[1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"]];
const ICONS = { call: Phone, whatsapp: MessageCircle, booking_sent: CalendarCheck };

/** The hour it started, in UK time. Exact times aren't saved. The zone tells
    apart the two hours that look the same when the clocks go back. */
function startedLabel(value) {
    const start = new Date(value);
    const hour = start.toLocaleTimeString("en-GB", {
        timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
    });
    const day = start.toLocaleDateString("en-GB", {
        timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short",
    });
    return `${day}, in the hour from ${hour}`;
}

function Journey({ journey }) {
    const steps = journey.events.map(({ type, path }) => ({
        type,
        text: type === "page" ? pageName(path) : EVENTS[type] ?? type,
    }));
    return (
        <li className="jn-card">
            <div className="jn-when">{startedLabel(journey.started_at)}</div>
            <ol className="jn-steps">
                <li className="jn-step jn-step--source">
                    <Globe size={14} aria-hidden="true" />
                    {SOURCES[journey.source] ?? SOURCES.direct}
                </li>
                {steps.map(({ type, text }, i) => {
                    const Icon = ICONS[type];
                    return (
                        <li key={i} className={`jn-step jn-step--${ENQUIRIES.includes(type) ? "enquiry" : type === "page" ? "page" : "form"}`}>
                            <ChevronRight size={14} className="jn-arrow" aria-hidden="true" />
                            <span>{Icon && <Icon size={14} aria-hidden="true" />}{text}</span>
                        </li>
                    );
                })}
            </ol>
        </li>
    );
}

export default function JourneysPage() {
    const [query, setQuery] = useState({ days: 7, filter: "all", page: 1, refresh: 0 });
    const [result, setResult] = useState(null);   // { query, body }, or { query, error: true }

    useEffect(() => {
        const controller = new AbortController();
        const { days, filter, page } = query;
        fetch(`/api/admin/journeys?${new URLSearchParams({ days, filter, page })}`, { signal: controller.signal })
            .then(async (res) => {
                if (res.status === 401) {
                    window.location.href = "/signin";
                    return;
                }
                const body = await res.json();
                setResult(body.success ? { query, body } : { query, error: true });
            })
            .catch(() => { if (!controller.signal.aborted) setResult({ query, error: true }); });
        return () => controller.abort();
    }, [query]);

    const loading = result?.query !== query;
    const body = result?.body;
    const change = (next) => setQuery((now) => ({ ...now, page: 1, ...next }));

    return (
        <div className="admin-dashboard">
            <div className="admin-main" aria-busy={loading}>
                <header className="admin-header">
                    <div className="admin-header-left">
                        <h1>Customer Journeys</h1>
                        <p>Only includes visitors who allow visit history. Each visit is deleted after 30 days.</p>
                    </div>
                    <div className="admin-header-actions jn-controls">
                        <label className="jn-period">
                            <span>Period</span>
                            <select value={query.days} onChange={(e) => change({ days: Number(e.target.value) })}>
                                {PERIODS.map(([days, label]) => <option key={days} value={days}>{label}</option>)}
                            </select>
                        </label>
                        <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => change({ refresh: query.refresh + 1 })}>
                            <RefreshCw size={16} aria-hidden="true" /> Refresh
                        </button>
                    </div>
                </header>

                {result?.error && !loading && (
                    <div className="jn-error" role="alert">Couldn&rsquo;t load customer journeys. Please try Refresh.</div>
                )}
                <p className="jn-status" role="status">{body && loading ? "Updating…" : ""}</p>
                {!body && loading && <div className="loading"><div className="loading-spinner" /><p>Loading journeys…</p></div>}

                {body && (
                    <>
                        <div className="jn-totals" role="group" aria-label="Show visits">
                            {TOTALS.map(({ key, label, Icon }) => (
                                <button
                                    key={key}
                                    type="button"
                                    className="jn-total"
                                    aria-pressed={query.filter === key}
                                    onClick={() => change({ filter: key })}
                                >
                                    <Icon size={18} aria-hidden="true" />
                                    <strong>{body.totals[key]}</strong>
                                    <span>{label}</span>
                                </button>
                            ))}
                        </div>
                        <p className="jn-note">
                            An enquiry is a tap on Call or WhatsApp, or a booking sent. A tap doesn&rsquo;t mean the call was
                            answered or a message was sent. Choose a total to see only those visits.
                        </p>

                        <div className="jn-columns">
                            <section aria-labelledby="jn-visits">
                                <h2 id="jn-visits">Visits</h2>
                                {body.data.length > 0 ? (
                                    <ul className="jn-list">
                                        {body.data.map((journey) => <Journey key={journey.id} journey={journey} />)}
                                    </ul>
                                ) : (
                                    <div className="empty-state">
                                        <div className="empty-state-icon"><Route size={40} strokeWidth={1.5} aria-hidden="true" /></div>
                                        <h3>No visits match</h3>
                                        <p>Try another total or period. Only visitors who allow visit history are included.</p>
                                    </div>
                                )}
                                {body.pagination.totalPages > 1 && (
                                    <div className="pagination">
                                        <button type="button" className="pagination-btn" disabled={loading || query.page <= 1} onClick={() => change({ page: query.page - 1 })}>Previous</button>
                                        <span className="pagination-info">Page {body.pagination.page} of {body.pagination.totalPages}</span>
                                        <button type="button" className="pagination-btn" disabled={loading || query.page >= body.pagination.totalPages} onClick={() => change({ page: query.page + 1 })}>Next</button>
                                    </div>
                                )}
                            </section>

                            <section aria-labelledby="jn-towns">
                                <h2 id="jn-towns">Top town pages</h2>
                                <div className="jn-towns">
                                    {body.towns.length > 0 ? (
                                        <table>
                                            <thead><tr><th scope="col">Page</th><th scope="col">Visits</th><th scope="col">With an enquiry</th></tr></thead>
                                            <tbody>
                                                {body.towns.map(({ path, visits, enquiries }) => (
                                                    <tr key={path}>
                                                        <th scope="row"><a href={path} target="_blank" rel="noopener">{pageName(path)}</a></th>
                                                        <td>{visits}</td>
                                                        <td>{enquiries}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    ) : <p>No town pages in the recorded visits for this period.</p>}
                                    <p className="jn-note">All visits in this period that included the page. The enquiry may have been made on another page.</p>
                                </div>
                            </section>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
