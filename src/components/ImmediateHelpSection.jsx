import "../styles/sections/immediate-help.css";
import { Phone, MapPin, Truck, CalendarDays } from "lucide-react";
import Link from "next/link";
import { getSettings } from "@/lib/settings";

export default async function ImmediateHelpSection({ settings: settingsProp }) {
    const { phone } = settingsProp || await getSettings();
    const displayPhone = phone ? phone.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3') : '0788 250 7772';
    const linkPhone = phone ? phone.replace(/\s+/g, '') : '07882507772';

    return (
        <section className="immediate-help">
            <h2>Broken Down Now? How to Get Help</h2>

            <div className="help-process">
                <div className="process-card">
                    <div className="process-icon">
                        <Phone size={28} strokeWidth={2} />
                    </div>
                    <h3>1. Call / WhatsApp</h3>
                    <p>Call or message us on <Link href={`tel:${linkPhone}`} className="phone-link">{displayPhone}</Link> and tell us what has happened.</p>
                </div>
                <div className="process-card">
                    <div className="process-icon">
                        <MapPin size={28} strokeWidth={2} />
                    </div>
                    <h3>2. Share Location Pin</h3>
                    <p>Send your exact location pin via WhatsApp so our driver can find you.</p>
                </div>
                <div className="process-card">
                    <div className="process-icon">
                        <Truck size={28} strokeWidth={2} />
                    </div>
                    <h3>3. Dispatch & ETA</h3>
                    <p>We&apos;ll give you an estimated arrival time and keep you updated.</p>
                </div>
            </div>

            <div className="needs-list-box">
                <h4>What we need for your quote:</h4>
                <div className="needs-grid">
                    <span className="need-item">Exact Location</span>
                    <span className="need-item">Vehicle Type</span>
                    <span className="need-item">Nature of Issue</span>
                    <span className="need-item">Destination</span>
                </div>
            </div>

            <div style={{ textAlign: 'center', marginTop: '20px' }}>
                <a href="/booking" className="book-now-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                    <CalendarDays size={18} />
                    <span>Or Book Online Now</span>
                </a>
            </div>

            <div className="safety-strip">
                <p><strong>Safety First:</strong> In an emergency, call 999 before you call us. Turn your hazard lights on. On a motorway, move left to an emergency area if you can, or the hard shoulder if there is one. If it&rsquo;s safe, get out on the side furthest from traffic and wait well away from your vehicle and the traffic, behind a barrier if there is one. On a motorway, if you can&rsquo;t reach a safer place and can&rsquo;t get out safely, or can&rsquo;t do this for another reason, such as a disability, stay in with your seat belt and hazard lights on and call 999 straight away.</p>
            </div>
        </section>
    );
}
