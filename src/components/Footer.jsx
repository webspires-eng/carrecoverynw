import Link from "next/link";
import { Phone, Clock, ShieldCheck, CalendarDays } from "lucide-react";

import CookieSettingsButton from "@/components/CookieSettingsButton";
import { getSettings } from "@/lib/settings";

export default async function Footer({ settings: settingsProp }) {
    const { business_name, phone } = settingsProp || await getSettings();
    const currentYear = new Date().getFullYear();
    const displayPhone = phone ? phone.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3') : '0788 250 7772';
    const linkPhone = phone ? phone.replace(/\s+/g, '') : '07882507772';

    return (
        <footer className="main-footer">
            <div className="footer-container">
                <div className="footer-grid">
                    {/* Brand Section */}
                    <div className="footer-brand">
                        <div className="logo-text">
                            CAR <span>RECOVERY</span>
                        </div>
                        <p className="brand-desc">
                            A 24/7 vehicle recovery and breakdown service.
                            Call us at any time, day or night.
                        </p>
                        <p className="brand-desc">Based in Romford, covering the whole UK</p>
                        <div className="trust-badge">
                            <ShieldCheck size={20} className="text-orange" />
                            <span>Fully Insured</span>
                        </div>
                    </div>


                    {/* Quick Links Section */}
                    <div className="footer-column">
                        <h4>Quick Links</h4>
                        <ul>
                            <li><Link prefetch={false} href="/booking" style={{ color: '#ff8c42', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '10px' }}><CalendarDays size={15} /><span>Book Now</span></Link></li>
                            <li><Link prefetch={false} href="/about-us">About Our Company</Link></li>
                            <li><Link prefetch={false} href="/contact-us">Contact Us</Link></li>
                            <li><Link prefetch={false} href="/areas">Areas We Cover</Link></li>
                            <li><Link prefetch={false} href="/sitemap-html">HTML Sitemap</Link></li>
                            <li><Link prefetch={false} href="/privacy-policy">Privacy Policy</Link></li>
                            <li><Link prefetch={false} href="/terms-of-service">Terms of Service</Link></li>
                        </ul>
                    </div>

                    {/* Contact Section */}
                    <div className="footer-contact-box">
                        <h4>Emergency Contact</h4>
                        <div className="contact-item">
                            <Clock size={18} className="text-orange" />
                            <span>Available 24 Hours / 7 Days</span>
                        </div>
                        <Link href={`tel:${linkPhone}`} className="footer-cta">
                            <Phone size={20} fill="white" />
                            {displayPhone}
                        </Link>
                        <p className="cta-note">We&apos;ll give you an estimated arrival time when you call</p>
                    </div>
                </div>

                <div className="footer-divider"></div>

                <div className="footer-bottom">
                    <p>© {currentYear} {business_name || 'Car Recovery UK'}. All rights reserved.</p>
                    <div className="footer-legal">
                        <Link prefetch={false} href="/privacy-policy">Privacy Policy</Link>
                        <CookieSettingsButton />
                    </div>
                </div>
            </div>
        </footer >
    );
}
