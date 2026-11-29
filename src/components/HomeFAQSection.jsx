"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import "../styles/sections/faq.css";

export default function HomeFAQSection() {
    const [activeIndex, setActiveIndex] = useState(null);

    const faqs = [
        {
            q: "How long will it take to reach me?",
            a: "It depends on your location and the traffic. We'll give you an estimated arrival time when you call."
        },
        {
            q: "Do you cover motorway recovery?",
            a: "Yes, we specialize in emergency motorway recovery on all major UK motorways (M1, M6, M25, M5, etc). In an emergency, call 999 first. Tell us the road, your direction of travel and the nearest marker or junction."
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
            a: "Yes, we can recover your vehicle to any destination of your choice, whether it's your home address, a preferred local garage, or a dealership anywhere in the UK."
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
            q: "What areas do you cover?",
            a: "We provide nationwide recovery services across the entire United Kingdom. From local breakdown assistance to long-distance transport, we have you covered."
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
            q: "How much does car recovery cost?",
            a: "Costs depend on distance and complexity. We provide a firm quote before we dispatch, so you know exactly what you'll pay with no hidden fees."
        }
    ];

    const toggleFAQ = (index) => {
        setActiveIndex(activeIndex === index ? null : index);
    };

    const faqSchema = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": faqs.map(faq => ({
            "@type": "Question",
            "name": faq.q,
            "acceptedAnswer": {
                "@type": "Answer",
                "text": faq.a
            }
        }))
    };

    return (
        <section className="faq-section">
            <h2>Car Recovery & Towing FAQs</h2>
            <div className="faq-container">
                {faqs.map((faq, index) => (
                    <div key={index} className={`faq-item ${activeIndex === index ? 'active' : ''}`}>
                        <button className="faq-question" onClick={() => toggleFAQ(index)}>
                            {faq.q}
                            {activeIndex === index ? <ChevronUp /> : <ChevronDown />}
                        </button>
                        <div className="faq-answer">
                            <p>{faq.a.split('.')[0]}.</p>
                            <p>{faq.a.split('.').slice(1).join('.')}</p>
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
