"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useEffect } from "react";
import { CircleCheck, CalendarCheck, Phone } from "lucide-react";

import { useSettings } from "@/components/SettingsProvider";

export default function HomeHeroSection({ location: defaultLocation = "United Kingdom" }) {
    // ?loc= (ad landing links) personalises the headline in the browser, so the
    // page itself can stay static.
    const [location, setLocation] = useState(defaultLocation);
    useEffect(() => {
        const loc = new URLSearchParams(window.location.search).get("loc");
        if (loc && loc.trim()) setLocation(loc.trim().slice(0, 60));
    }, []);
    const { phone } = useSettings();
    const [isSticky, setIsSticky] = useState(false);

    // Format phone for display (e.g., 0788 250 7772)
    const displayPhone = phone ? phone.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3') : '0788 250 7772';
    // Clean phone for links (e.g., 07882507772)
    const linkPhone = phone ? phone.replace(/\s+/g, '') : '07882507772';

    useEffect(() => {
        const handleScroll = () => {
            if (window.scrollY > 600 && window.innerWidth <= 768) {
                setIsSticky(true);
            } else {
                setIsSticky(false);
            }
        };

        window.addEventListener("scroll", handleScroll);
        return () => window.removeEventListener("scroll", handleScroll);
    }, []);

    const features = [
        "Arrival Estimate When You Call",
        "Transparent Pricing",
        "Flatbed Recovery",
        "Trusted & Reliable Service",
        "24/7 Car Recovery Service",
        "Careful Vehicle Loading",
    ];

    return (
        <>
            {/* Mobile Call Banner */}
            <div className={`call-banner ${isSticky ? "is-sticky" : ""}`}>
                <Link href={`tel:${linkPhone}`} className="call-box">
                    <div className="phone-icon">
                        <Phone size={20} fill="currentColor" strokeWidth={0} aria-hidden="true" />
                    </div>
                    <div className="call-details">
                        <span>{displayPhone}</span>
                        <span className="subtext">24/7 Service • Call Now</span>
                    </div>
                </Link>

            </div>

            {/* Hero Section */}
            <section className="layout1">
                <div className="title-info">
                    <h4>24 Hours</h4>
                    {/* Removed "& Outskirts" for Home Page version */}
                    <h1>Car Recovery Service In <span className="location-name">{location}</span></h1>

                    <ul className="service-list">
                        {features.map((feature, index) => (
                            <li key={index}>
                                <CircleCheck size={30} color="white" fill="#158d3dff" />
                                {feature}
                            </li>
                        ))}
                    </ul>

                    <div className="contact">
                        <Link href={`tel:${linkPhone}`}>
                            <button>
                                {displayPhone}
                                <span>24/7 Service • Call Now</span>
                            </button>
                        </Link>
                        <Link prefetch={false} href="/booking" className="book-now-btn" style={{ marginTop: '12px', width: '290px', justifyContent: 'center', padding: '16px 24px', fontSize: '1.1rem' }}>
                            <CalendarCheck size={22} />
                            Book Now Online
                        </Link>
                        <div className="contact-button">
                            <p>Arrival estimate when you call</p>
                            <p style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>*Arrival times depend on traffic and exact location.</p>
                        </div>
                        <div className="reviews-wrapper">
                            <span style={{ color: '#ffb400', fontSize: '18px' }}>★★★★★</span>
                            <span style={{ fontWeight: '700', color: 'var(--primary-blue)' }}>5.0</span>
                            <span style={{ color: '#666', fontSize: '14px' }}>| 1000+ Google Reviews</span>
                        </div>
                    </div>
                </div>

                <div className="container-hero">
                    <Image
                        src="https://storage.googleapis.com/msgsndr/XC3tce6DM0fYi7gpF790/media/6983318545998675693c6ba8.jpg"
                        alt="24/7 car recovery service in the United Kingdom"
                        width={800}
                        height={533}
                        className="hero-image"
                        loading="eager"
                        fetchPriority="high"
                    />
                </div>
            </section>
        </>
    );
}
