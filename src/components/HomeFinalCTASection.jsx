"use client";

import Link from "next/link";
import { Phone, MessageSquare, Star, Clock, Shield, MapPin, CalendarCheck } from "lucide-react";
import "../styles/sections/final-cta.css";
import { useSettings } from "@/components/SettingsProvider";

export default function HomeFinalCTASection() {
    const { phone, whatsapp } = useSettings();
    const displayPhone = phone ? phone.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3') : '0788 250 7772';
    const linkPhone = phone ? phone.replace(/\s+/g, '') : '07882507772';

    // Static context for Home Page
    const location = "United Kingdom";

    return (
        <section className="final-cta">
            <div className="cta-bg-overlay"></div>
            <div className="final-cta-content">
                <div className="cta-badge-row">
                    <span className="cta-badge">
                        <Clock size={16} />
                        24/7 Available
                    </span>
                    <span className="cta-badge">
                        <Shield size={16} />
                        Fully Insured
                    </span>
                    <span className="cta-badge">
                        <MapPin size={16} />
                        Nationwide
                    </span>
                </div>

                <h2>Need 24/7 Car Recovery Across the <span className="location-name">{location}</span>?</h2>
                <p>Car recovery when you&apos;re stuck, day or night. Call us with your location and we&apos;ll give you an estimated arrival time.</p>

                <div className="cta-buttons-large">
                    <Link href={`tel:${linkPhone}`} className="cta-btn-main call">
                        <div className="btn-icon">
                            <Phone size={28} />
                        </div>
                        <div className="btn-text">
                            <span className="btn-label">Call Now</span>
                            <span className="btn-number">{displayPhone}</span>
                        </div>
                    </Link>
                    <Link href={`https://wa.me/${whatsapp}`} target="_blank" className="cta-btn-main whatsapp">
                        <div className="btn-icon">
                            <MessageSquare size={28} />
                        </div>
                        <div className="btn-text">
                            <span className="btn-label">WhatsApp</span>
                            <span className="btn-number">Send Location</span>
                        </div>
                    </Link>
                    <Link prefetch={false} href="/booking" className="cta-btn-main" style={{ background: 'linear-gradient(135deg, #253d98, #1a3a8f)' }}>
                        <div className="btn-icon">
                            <CalendarCheck size={28} />
                        </div>
                        <div className="btn-text">
                            <span className="btn-label">Book Online</span>
                            <span className="btn-number">Quick Form</span>
                        </div>
                    </Link>
                </div>

                <div className="final-proof">
                    <div className="proof-stars">
                        {[...Array(5)].map((_, i) => (
                            <Star key={i} size={20} fill="#fffd00" color="#fffd00" />
                        ))}
                    </div>
                    <div className="proof-text">
                        <span className="rating">5.0</span>
                        <span className="reviews">1000+ Google Reviews</span>
                    </div>
                </div>

                <p className="cta-disclaimer">*ETA depends on traffic & exact location</p>
            </div>
        </section>
    );
}
