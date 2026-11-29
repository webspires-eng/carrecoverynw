"use client";

import { useState } from "react";
import { CircleCheck } from "lucide-react";
import HighlightedText from "@/components/HighlightedText";

const PREVIEW_WORDS = 30;

function truncateWords(text, n) {
    const words = (text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length <= n) return { preview: text, isTruncated: false };
    return { preview: words.slice(0, n).join(' ') + '…', isTruncated: true };
}

function ServiceDescription({ text, location }) {
    const [expanded, setExpanded] = useState(false);
    const { preview, isTruncated } = truncateWords(text, PREVIEW_WORDS);
    const shown = expanded || !isTruncated ? text : preview;

    return (
        <p>
            <HighlightedText text={shown} location={location} />
            {isTruncated && (
                <>
                    {' '}
                    <button
                        type="button"
                        onClick={() => setExpanded(v => !v)}
                        className="service-read-more"
                    >
                        {expanded ? 'Read less' : 'Read more'}
                    </button>
                </>
            )}
        </p>
    );
}

export default function ServicesSection({ location = "your area", majorRoads = [], services: dynamicServices = [] }) {
    const majorRoadsStr = (majorRoads && majorRoads.length > 0)
        ? majorRoads.slice(0, 3).join('/')
        : "nearby main roads";

    const defaultServices = [
        {
            title: "Emergency Breakdown Recovery",
            description: `Available 24/7, our emergency recovery team handles breakdowns, accidents, and roadside issues across ${location} & outskirts.`
        },
        {
            title: "Roadside Assistance",
            description: "Roadside help with flat tyres, jump starts, and minor mechanical issues."
        },
        {
            title: "Vehicle Transportation",
            description: "Safe, fully insured door-to-door transport for cars, vans, and motorcycles locally or nationwide."
        },
        {
            title: "Jump Start Service",
            description: "Battery help available 24/7. If a jump start does not work, we can recover your vehicle to a garage."
        },
        {
            title: "Low Vehicle Recovery",
            description: "Specialist flatbed trucks and ramps that help protect sports cars, lowered vehicles, and luxury cars."
        },
        {
            title: `Motorway Recovery (${majorRoadsStr})`,
            description: "Recovery for motorway breakdowns. We understand the safety risks involved."
        }
    ];

    // Skip incomplete records. With none left, show the defaults.
    const validServices = (dynamicServices || [])
        .filter(s => typeof s?.title === 'string' && s.title && typeof s.description === 'string' && s.description);
    const servicesToDisplay = validServices.length > 0
        ? validServices.map(s => ({
            ...s,
            title: s.title.replaceAll('{{majorRoads}}', majorRoadsStr).replaceAll('{{location}}', location),
            description: s.description.replaceAll('{{majorRoads}}', majorRoadsStr).replaceAll('{{location}}', location)
        }))
        : defaultServices;

    return (
        <section className="layout4">
            <h2>
                24/7 Car Recovery in <span className="location-name">{location}</span>
            </h2>
            <p className="section-description">
                From emergency breakdowns to scheduled vehicle transport, we cover all your recovery needs in <span className="location-name">{location}</span> and beyond.
            </p>

            <div className="maintainence">
                <div className="m-image"></div>

                <div className="service2-list">
                    {servicesToDisplay.map((service, index) => (
                        <div key={index}>
                            <div className="service-item">
                                <CircleCheck size={22} color="white" fill="#3ec56c" />
                                <h2><HighlightedText text={service.title} location={location} /></h2>
                            </div>
                            <ServiceDescription text={service.description} location={location} />
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}
