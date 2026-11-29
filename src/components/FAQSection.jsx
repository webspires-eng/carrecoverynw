"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import "../styles/sections/faq.css";

const defaultFaqs = [
    {
        q: "How long will it take to reach me in {{location}}?",
        a: "It depends on your location and the traffic. We'll give you an estimated arrival time when you call."
    },
    {
        q: "Do you cover motorway recovery ({{majorRoads}})?",
        a: "Yes, we specialize in emergency motorway recovery on the {{majorRoads}} and major A-roads. In an emergency, call 999 first. Tell us the road, your direction of travel and the nearest marker or junction."
    },
    {
        q: "How do I share my location on WhatsApp?",
        a: "Simply tap the '+' or paperclip icon in our WhatsApp chat, select 'Location', and then 'Send Your Current Location' for real-time navigation."
    },
    {
        q: "Can you recover low cars or sports cars?",
        a: "Yes, we use specialized flatbed recovery trucks and ramps designed for low-clearance vehicles. Flatbed loading helps protect low cars."
    },
    {
        q: "Can you tow my car to any garage or home address?",
        a: "Yes, we can recover your vehicle to any destination of your choice, whether it's your home address, a preferred local garage, or a dealership."
    },
    {
        q: "What payment methods do you accept?",
        a: "We accept all major credit/debit cards, bank transfers, and cash. You will receive a full receipt for your insurance or records."
    },
    {
        q: "Can I pre-book vehicle transportation?",
        a: "Absolutely. We offer scheduled vehicle transport for dealership pickups, car shows, or moving house. Call us for a customized quote."
    },
    {
        q: "Do you offer jump starts and battery assistance 24/7?",
        a: "Yes, we provide 24/7 jump start services. If your battery is dead, we'll get you started or recover you to a shop if a replacement is needed."
    },
    {
        q: "Will you keep me updated on the driver's ETA?",
        a: "Yes, we keep you updated throughout. You can call or message us on WhatsApp for an update."
    },
    {
        q: "What areas outside {{location}} do you cover?",
        a: "We cover the whole of the UK. Long-distance recovery can be pre-arranged."
    },
    {
        q: "What information do you need when I call?",
        a: "We need your exact location (postcode or landmark), vehicle type, the nature of the issue, and your intended destination."
    },
    {
        q: "Are you available 24/7 including bank holidays?",
        a: "Yes, we are open 24 hours a day, 365 days a year, including Christmas Day, New Year, and all Bank Holidays."
    },
    {
        q: "How much does car recovery cost in {{location}}?",
        a: "Costs depend on distance and complexity. We provide a firm quote before we dispatch, so you know exactly what you'll pay."
    }
];

const text = (value) => (typeof value === 'string' ? value.trim() : '');

// First sentence, then the rest. It does not split inside "1.9m" or "e.g.", and
// never adds or removes words, so the answer still matches its FAQ markup.
function splitAnswer(answer) {
    const match = answer.match(/^([\s\S]*?[^.\s][^.\s][.!?])\s+([\s\S]+)$/);
    return match ? [match[1], match[2]] : [answer];
}

export default function FAQSection({ customFaqs = [], location, majorRoads = [] }) {
    const [activeIndex, setActiveIndex] = useState(null);

    const roads = majorRoads?.length > 0 ? majorRoads.slice(0, 3).join('/') : "nearby main roads";
    const fill = (value) => value
        .replace(/{{location}}/g, () => location || 'your area')
        .replace(/{{majorRoads}}/g, () => roads);

    // Read the same way as areaFaqs() in lib/businessSchema.js, so the FAQ
    // markup matches these questions. With no usable entries, show the defaults.
    const validFaqs = (Array.isArray(customFaqs) ? customFaqs : [])
        .map(f => ({ q: text(f?.question || f?.q), a: text(f?.answer || f?.a) }))
        .filter(f => f.q && f.a);
    const displayFaqs = (validFaqs.length > 0 ? validFaqs : defaultFaqs)
        .map(f => ({ q: fill(f.q), a: fill(f.a) }));

    const toggleFAQ = (index) => {
        setActiveIndex(activeIndex === index ? null : index);
    };

    return (
        <section className="faq-section">
            <h2>Car Recovery & Towing FAQs</h2>
            <div className="faq-container">
                {displayFaqs.map((faq, index) => (
                    <div key={index} className={`faq-item ${activeIndex === index ? 'active' : ''}`}>
                        <button className="faq-question" onClick={() => toggleFAQ(index)}>
                            {faq.q}
                            {activeIndex === index ? <ChevronUp /> : <ChevronDown />}
                        </button>
                        <div className="faq-answer">
                            {splitAnswer(faq.a).map((part, i) => <p key={i}>{part}</p>)}
                        </div>
                    </div>
                ))}
            </div>
            <div style={{ textAlign: 'center', marginTop: '30px', color: '#888' }}>
                <p>Have more questions? Call us 24/7.</p>
            </div>
        </section>
    );
}
