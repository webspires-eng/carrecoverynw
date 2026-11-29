"use client";

import { ShieldCheck, Truck, Anchor, Zap, CheckCircle2, XCircle, Award } from "lucide-react";
import "../styles/sections/damage-free.css";

const protectionPoints = [
    {
        icon: Truck,
        title: "Correct Truck for the Job",
        description: "Modern flatbeds and specialized equipment specifically chosen for your vehicle type."
    },
    {
        icon: Anchor,
        title: "Secure Loading & Strapping",
        description: "Professional soft-strap tie-downs help secure your car and protect its wheels and suspension."
    },
    {
        icon: Zap,
        title: "Low Vehicle Friendly",
        description: "Specialized ramps for sports cars and lowered vehicles to help protect the bumpers and underbody."
    },
    {
        icon: ShieldCheck,
        title: "Trained Operators",
        description: "We load and unload your vehicle with care."
    }
];

export default function HomeDamageFreeSection() {
    return (
        <section className="damage-free">
            <div className="damage-free-header">
                <span className="damage-badge">Careful Loading</span>
                <h2>How We Help Protect Your Vehicle</h2>
                <p className="damage-subtitle">Professional equipment and trained operators help protect your vehicle</p>
            </div>

            <div className="damage-free-grid">
                <div className="protection-content">
                    {protectionPoints.map((item, index) => {
                        const IconComponent = item.icon;
                        return (
                            <div key={index} className="protection-item">
                                <div className="protection-icon">
                                    <IconComponent size={24} />
                                </div>
                                <div className="protection-text">
                                    <h3>{item.title}</h3>
                                    <p>{item.description}</p>
                                </div>
                                <div className="item-number">{String(index + 1).padStart(2, '0')}</div>
                            </div>
                        );
                    })}
                </div>

                <div className="visual-diff">
                    <div className="diff-header">
                        <Award size={32} className="diff-header-icon" />
                        <h4>Why the Right Equipment Matters</h4>
                    </div>
                    <div className="diff-box">
                        <div className="diff-item flatbed">
                            <div className="diff-icon good">
                                <CheckCircle2 size={28} />
                            </div>
                            <strong>Flatbed Loading</strong>
                            <ul>
                                <li>Full-support flatbed recovery</li>
                                <li>All wheels off the road</li>
                                <li>Soft-strap protection</li>
                                <li>Insurance covered</li>
                            </ul>
                        </div>
                        <div className="diff-divider">
                            <span>VS</span>
                        </div>
                        <div className="diff-item other">
                            <div className="diff-icon bad">
                                <XCircle size={28} />
                            </div>
                            <strong>Wheels-Down Towing</strong>
                            <ul>
                                <li>Some wheels stay on the road</li>
                                <li>Can damage some AWD systems</li>
                                <li>Can scrape low bumpers</li>
                                <li>Does not suit every vehicle</li>
                            </ul>
                        </div>
                    </div>
                    <div className="diff-footer">
                        <p>The right method depends on the vehicle, the fault and the space around it.</p>
                    </div>
                </div>
            </div>
        </section>
    );
}
