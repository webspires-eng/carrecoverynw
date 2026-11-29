import { canonicalUrl } from '@/lib/seoSettings';

export async function generateMetadata() {
    return {
        title: 'Book Now | 24/7 Car Recovery Service UK',
        description: 'Book your car recovery service online. Nationwide coverage, 24/7 availability. Fill in the form and we\'ll give you an estimated arrival time when we speak.',
        alternates: {
            canonical: await canonicalUrl('/booking'),
        },
    };
}

export default function BookingLayout({ children }) {
    return children;
}
