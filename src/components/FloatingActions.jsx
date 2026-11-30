"use client";

import { useSettings } from "@/components/SettingsProvider";
import { Phone, CalendarCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

export default function FloatingActions() {
    const { phone, whatsapp } = useSettings();
    const [isVisible, setIsVisible] = useState(false);

    const cleanPhone = phone ? phone.replace(/\s+/g, '') : "07882507772";
    const whatsappNumber = whatsapp || (cleanPhone.startsWith('0') ? '44' + cleanPhone.substring(1) : cleanPhone);
    const whatsappLink = `https://wa.me/${whatsappNumber}`;
    const callLink = `tel:${cleanPhone}`;

    useEffect(() => {
        const handleScroll = () => {
            setIsVisible(window.scrollY > 300);
        };
        window.addEventListener("scroll", handleScroll);
        return () => window.removeEventListener("scroll", handleScroll);
    }, []);

    const containerStyle = {
        position: 'fixed',
        right: '20px',
        bottom: '30px',
        display: 'flex',
        flexDirection: 'column',
        gap: '15px',
        zIndex: 99999,
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? 'translateX(0)' : 'translateX(40px)',
        pointerEvents: isVisible ? 'auto' : 'none',
        transition: 'all 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
    };

    const iconWrapperBase = {
        width: '60px',
        height: '60px',
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'white',
        boxShadow: '0 12px 30px rgba(0, 0, 0, 0.3)',
    };

    return (
        <div className="floating-actions" style={containerStyle}>
            {/* Book Now Button */}
            <Link prefetch={false} href="/booking" aria-label="Book Now" style={{ textDecoration: 'none' }}>
                <div style={{ ...iconWrapperBase, background: 'linear-gradient(135deg, #253d98, #1a3a8f)' }}>
                    <CalendarCheck size={28} color="white" />
                </div>
            </Link>
            {/* WhatsApp Button */}
            <Link prefetch={false} href={whatsappLink} aria-label="WhatsApp" style={{ textDecoration: 'none' }}>
                <div style={{ ...iconWrapperBase, background: '#25D366' }}>
                    {/* WhatsApp glyph inline — replaces the react-icons dependency */}
                    <svg width="32" height="32" viewBox="0 0 448 512" fill="white" aria-hidden="true">
                        <path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z"/>
                    </svg>
                </div>
            </Link>
        </div>
    );
}
