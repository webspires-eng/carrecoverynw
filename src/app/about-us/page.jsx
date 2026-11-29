import BasicPage from '@/components/BasicPage';
import PageSchemaMarkup from '@/components/PageSchemaMarkup';
import { getSettings } from '@/lib/settings';

export const metadata = {
    title: 'About Us | Car Recovery UK',
    description: 'Learn more about Car Recovery UK, a 24/7 vehicle recovery and breakdown service.',
};

export default async function AboutUs() {
    const settings = await getSettings();

    return (
        <BasicPage
            title="About Us"
            schemaMarkup={<PageSchemaMarkup pageType="about" settings={settings} />}
            content={
                <>
                    <p>Welcome to Car Recovery UK, a vehicle recovery and breakdown assistance service. We are based in Romford and cover the whole UK.</p>

                    <h2 style={{ marginTop: '30px' }}>Our Mission</h2>
                    <p>Our mission is simple: to provide safe, careful vehicle recovery. We understand that being stranded on the roadside is a stressful experience, and your safety comes first.</p>

                    <h2 style={{ marginTop: '30px' }}>Our Team</h2>
                    <p>Our trained team recovers and transports vehicles across the UK. We aim to treat you and your vehicle with care.</p>

                    <h2 style={{ marginTop: '30px' }}>Website Information</h2>
                    <p>We want the information on this website to be accurate and useful. If you spot a mistake, please contact us. In an emergency, call 999 first.</p>
                </>
            }
        />
    );
}

