import Image from "next/image";
import Link from "next/link";
import { getSettings } from "@/lib/settings";

export default async function StepsSection({ settings: settingsProp }) {
    const { phone } = settingsProp || await getSettings();
    const displayPhone = phone ? phone.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3') : '0788 250 7772';
    const linkPhone = phone ? phone.replace(/\s+/g, '') : '07882507772';

    const steps = [
        {
            icon: "/call-3-CKgjkqAH.png",
            title: "CONTACT AND DISPATCH",
            description: "Tell us where you are and what has happened. We'll give you an estimated arrival time when you call."
        },
        {
            icon: "/truckicon.png",
            title: "SECURE TOWING",
            description: "Once we have your car, we will securely tow your vehicle to your desired final destination. The loading method depends on your vehicle and the fault."
        },
        {
            icon: "/call-5-QnYEx6Ul.png",
            title: "TRANSPARENT BILLING",
            description: "All bills are transparent and fair pricing. Before we begin recovering your car, we make sure you know the price."
        }
    ];

    return (
        <section className="layout2">
            <h2>Get Your Car Recovered</h2>
            <h3>in 3 Easy Steps</h3>

            <div className="service">
                {steps.map((step, index) => (
                    <div key={index} className="contact1" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <Image
                            src={step.icon}
                            alt={step.title}
                            width={118}
                            height={118}
                            className="call"
                            style={{ objectFit: 'contain' }}
                        />
                        <h2 style={{
                            fontFamily: 'Rubik, sans-serif',
                            fontWeight: 800,
                            fontSize: '22px',
                            color: '#ED4705',
                            lineHeight: '22px',
                            marginTop: '20px',
                            marginBottom: '10px'
                        }}>
                            {step.title}
                        </h2>
                        <p>{step.description}</p>
                    </div>
                ))}
            </div>

            <div className="contact" style={{ marginTop: '30px', alignItems: 'center' }}>
                <Link href={`tel:${linkPhone}`}>
                    <button>
                        {displayPhone}
                        <span>24/7 Service • Call Now</span>
                    </button>
                </Link>
                <div className="contact-button" style={{ textAlign: 'center' }}>
                    <p>Arrival estimate when you call</p>
                    <p style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>*Arrival times depend on traffic and exact location.</p>
                </div>
            </div>
        </section>
    );
}
