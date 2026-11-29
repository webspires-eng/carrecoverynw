import BasicPage from '@/components/BasicPage';
import PageSchemaMarkup from '@/components/PageSchemaMarkup';
import { getSettings } from '@/lib/settings';

export const metadata = {
    title: 'Contact Us | Car Recovery UK',
    description: 'Get in touch with us for 24/7 emergency car recovery and towing services.',
};

export default async function ContactUs() {
    const settings = await getSettings();
    const linkPhone = settings.phone.replace(/\s+/g, '');
    const linkStyle = { color: 'inherit', textDecoration: 'none' };

    return (
        <BasicPage
            title="Contact Us"
            schemaMarkup={<PageSchemaMarkup pageType="contact" settings={settings} />}
            content={
                <>
                    <p>If you need help now, please call our 24/7 emergency line on <strong><a href={`tel:${linkPhone}`} style={linkStyle}>{settings.phone}</a></strong>.</p>

                    <div style={{ marginTop: '40px', padding: '30px', background: '#f8fafc', borderRadius: '12px' }}>
                        <h3>Emergency Hotline</h3>
                        <p style={{ fontSize: '1.5rem', fontWeight: '800', color: '#ed4705' }}><a href={`tel:${linkPhone}`} style={linkStyle}>{settings.phone}</a></p>

                        <h3 style={{ marginTop: '20px' }}>Where We Are Based</h3>
                        <p>Based in Romford, covering the whole UK</p>
                    </div>
                </>
            }
        />
    );
}
