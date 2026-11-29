import "../styles/sections/map-section.css";
import { Phone, MapPin, Clock, Building2 } from "lucide-react";
import { getSettings } from "@/lib/settings";

export default async function MapSection({ location, settings: settingsProp }) {
    const { business_name, phone } = settingsProp || await getSettings();
    const displayPhone = phone ? phone.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3') : '0788 250 7772';
    const linkPhone = phone ? phone.replace(/\s+/g, '') : '07882507772';

    // The map shows an area we cover, not where the business is (that is in the footer).
    const mapQuery = location ? `${location}, UK` : 'United Kingdom';
    const serviceAreaText = location ? `${location} & Surrounding Areas` : 'United Kingdom';

    return (
        <section className="map-section">
            <h2>Service Area Map</h2>

            <div className="map-container-grid">
                <div className="nap-block">
                    <h3>Business Details</h3>

                    <div className="nap-item">
                        <div className="icon-circle"><Building2 size={24} /></div>
                        <div>
                            <h4>Business Name</h4>
                            <p>{business_name || 'Car Recovery UK Services Ltd'}</p>
                        </div>
                    </div>

                    <div className="nap-item">
                        <div className="icon-circle"><Phone size={24} /></div>
                        <div>
                            <h4>Emergency Phone</h4>
                            <p><a href={`tel:${linkPhone}`} style={{ textDecoration: 'none', color: 'inherit' }}>{displayPhone}</a></p>
                        </div>
                    </div>

                    <div className="nap-item">
                        <div className="icon-circle"><Clock size={24} /></div>
                        <div>
                            <h4>Service Hours</h4>
                            <p>Available 24/7 (Emergency & Pre-booked)</p>
                        </div>
                    </div>

                    <div className="nap-item">
                        <div className="icon-circle"><MapPin size={24} /></div>
                        <div>
                            <h4>Area We Cover</h4>
                            <p>{serviceAreaText}</p>
                        </div>
                    </div>
                </div>

                <div className="map-wrapper">
                    <iframe
                        width="100%"
                        height="450"
                        src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&t=&z=13&ie=UTF8&iwloc=&output=embed`}
                        style={{ border: 0 }}
                        allowFullScreen=""
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                        title={`Map of ${location || 'the UK'}, an area we cover`}
                    ></iframe>
                </div>
            </div>
        </section>
    );
}
