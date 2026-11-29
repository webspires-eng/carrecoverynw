import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { getSettings } from "@/lib/settings";

export default async function WhyChooseUsSection({ settings: settingsProp }) {
    const { phone } = settingsProp || await getSettings();
    const displayPhone = phone ? phone.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3') : '0788 250 7772';
    const linkPhone = phone ? phone.replace(/\s+/g, '') : '07882507772';

    const features = [
        {
            title: "Arrival Estimate",
            description: "We'll give you an estimated arrival time when you call."
        },
        {
            title: "24/7 Availability",
            description: "We're here for you around the clock."
        },
        {
            title: "Expertise",
            description: "Trained operators who recover cars, vans and motorcycles."
        }
    ];

    return (
        <section className="layout-6">
            <div className="heading-6">
                <h2>WHY CHOOSE US</h2>
            </div>

            <div className="container-6">
                <div className="image-wrapper-container">
                    <div className="image-wrapper"></div>
                    <div className="image-container"></div>
                </div>

                <div className="text-container">
                    {features.map((feature, index) => (
                        <div key={index}>
                            <div className="service-item2">
                                <CircleCheck size={24} color="white" fill="#3ec56c" />
                                <h2>{feature.title}</h2>
                            </div>
                            <p>{feature.description}</p>
                        </div>
                    ))}

                    <div className="contact">
                        <Link href={`tel:${linkPhone}`}>
                            <button>
                                {displayPhone}
                                <span>24/7 Service • Call Now</span>
                            </button>
                        </Link>

                    </div>
                </div>
            </div>
        </section>
    );
}
