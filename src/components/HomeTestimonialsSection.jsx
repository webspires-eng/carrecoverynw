import TestimonialSlider from "@/components/TestimonialSlider";
import { SHOW_TESTIMONIALS } from "@/components/unconfirmedContent";

export default function HomeTestimonialsSection() {
    const testimonials = [
        {
            image: "/testimonial-1.jpg",
            name: "James Harrison",
            rating: 5,
            text: "Incredible response time! I was stranded in the rain and they were there in 15 minutes. Professional, safe, and very fairly priced."
        },
        {
            image: "/testimonial_woman_white.png",
            name: "Sarah Jenkins",
            rating: 5,
            text: "Absolutely brilliant service. The driver was very helpful and got my car to the garage without any hassle. Highly recommend to everyone!"
        },
        {
            image: "/profile-2-Cyl0lhX-.jpeg",
            name: "David Miller",
            rating: 5,
            // Replaced generic location with "the UK" for Home Page context
            text: "Top notch recovery service. Transparent about the cost from the start and no hidden fees. Definitely the best in the UK."
        }
    ];
    return (
        <section className="layout5">
            <div style={{ textAlign: 'center', marginBottom: '30px' }}>
                <span style={{ display: 'inline-block', background: '#e6ffed', color: '#1a7f37', padding: '5px 15px', borderRadius: '50px', fontWeight: 700, fontSize: '0.9rem', marginBottom: '15px', border: '1px solid #2da44e33' }}>
                    Google Reviews
                </span>
            </div>
            <h2>5.0 Rated on Google (1,207 Reviews)</h2>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px', marginBottom: '20px' }}>
                <span style={{ fontSize: '2.5rem', fontWeight: 800, color: 'var(--primary-blue)' }}>5.0</span>
                <span style={{ color: '#ffb400', fontSize: '2rem' }}>★★★★★</span>
            </div>

            <div className="hrline">
                <hr />
            </div>

            {SHOW_TESTIMONIALS && <TestimonialSlider testimonials={testimonials} />}
        </section>
    );
}
