"use client";

import Image from "next/image";
import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

// The quotes and photos. Shown only while SHOW_TESTIMONIALS is on.
export default function TestimonialSlider({ testimonials }) {
    const [currentIndex, setCurrentIndex] = useState(0);
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const checkMobile = () => {
            setIsMobile(window.innerWidth <= 768);
        };
        checkMobile();
        window.addEventListener("resize", checkMobile);
        return () => window.removeEventListener("resize", checkMobile);
    }, []);

    const nextSlide = () => {
        if (!isMobile) return;
        setCurrentIndex((prev) => (prev === testimonials.length - 1 ? 0 : prev + 1));
    };

    const prevSlide = () => {
        if (!isMobile) return;
        setCurrentIndex((prev) => (prev === 0 ? testimonials.length - 1 : prev - 1));
    };

    useEffect(() => {
        if (!isMobile) return;
        const timer = setInterval(nextSlide, 5000);
        return () => clearInterval(timer);
    }, [isMobile]);

    return (
        <div className="testimonial-slider-container">
            <div
                className="testimonial-track"
                style={{
                    transform: isMobile ? `translateX(-${currentIndex * 100}%)` : 'none',
                    display: 'flex',
                    transition: isMobile ? 'transform 0.5s ease-in-out' : 'none'
                }}
            >
                {testimonials.map((testimonial, index) => (
                    <div key={index} className="testimonial-slide">
                        <div className="card">
                            <div className="profile-img">
                                <Image
                                    src={testimonial.image}
                                    alt={testimonial.name}
                                    width={100}
                                    height={100}
                                />
                            </div>
                            <div className="card-body">
                                <p className="testimonial">&quot;{testimonial.text}&quot;</p>
                                <div className="rating">
                                    <h5>{testimonial.name}</h5>
                                    <div className="stars">
                                        {"★".repeat(testimonial.rating)}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Slider Arrows - Only on Mobile */}
            {isMobile && (
                <div className="slider-controls">
                    <button onClick={prevSlide} className="slider-arrow prev" aria-label="Previous">
                        <ChevronLeft size={24} />
                    </button>
                    <button onClick={nextSlide} className="slider-arrow next" aria-label="Next">
                        <ChevronRight size={24} />
                    </button>
                </div>
            )}
        </div>
    );
}
