import { Battery, Car, Route, Lock, TriangleAlert, Truck, CheckCircle2 } from "lucide-react";
import HighlightedText from "@/components/HighlightedText";
import { getRecoveryCards } from "@/components/recoveryCards";
import "../styles/sections/real-recoveries.css";

const iconMap = {
    Battery,
    Car,
    Route,
    Lock,
    TriangleAlert,
    Truck
};

export default function RealRecoveriesSection({ location = "your area", majorRoads = [], recoveries = [] }) {
    const roads = majorRoads?.length > 0 ? majorRoads.slice(0, 3).join('/') : "nearby main roads";
    const cards = getRecoveryCards(recoveries, { location, roads });

    return (
        <section className="real-recoveries">
            <div className="recoveries-header">
                <span className="recoveries-badge">How We Can Help</span>
                <h2>Examples of Jobs We Handle</h2>
                <p className="recoveries-subtitle">See what we can help with and what to tell us when you call</p>
            </div>

            <div className="recoveries-grid">
                {cards.map((item, index) => {
                    const IconComponent = iconMap[item.icon_name] || Truck;

                    return (
                        <div key={index} className={`recovery-card recovery-${item.color_theme}`}>
                            <div className="recovery-icon-wrapper">
                                <div className={`recovery-icon icon-${item.color_theme}`}>
                                    <IconComponent size={24} />
                                </div>
                            </div>
                            <div className="recovery-content">
                                <div className="recovery-header">
                                    <span className={`recovery-tag tag-${item.color_theme}`}>{item.type}</span>
                                    <h3><HighlightedText text={item.title} location={location} /></h3>
                                </div>
                                <p><HighlightedText text={item.description} location={location} /></p>
                                {item.status && (
                                    <div className="recovery-meta">
                                        <span className="status">
                                            <CheckCircle2 size={14} />
                                            {item.status}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
