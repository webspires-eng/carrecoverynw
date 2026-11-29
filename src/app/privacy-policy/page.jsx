import BasicPage from '@/components/BasicPage';
import PageSchemaMarkup from '@/components/PageSchemaMarkup';
import { getSettings } from '@/lib/settings';

export const metadata = {
    title: 'Privacy Policy | Car Recovery UK',
    robots: {
        index: false,
        follow: false,
    },
};

export default async function PrivacyPolicy() {
    const settings = await getSettings();

    return (
        <BasicPage
            title="Privacy Policy"
            schemaMarkup={<PageSchemaMarkup pageType="privacy" settings={settings} />}
            content={
                <>
                    <p>Last updated: November 2026</p>
                    <p>At Car Recovery UK, we take your privacy seriously. This policy describes how we collect, use, and handle your information when you use our services.</p>

                    <h2 style={{ marginTop: '30px' }}>Information We Collect</h2>
                    <p>The booking form needs your name, phone number, pickup and drop-off locations, and service type. It also needs your vehicle&rsquo;s make and model, unless our lookup finds the vehicle. It then fills in the make, and the model is optional. Your registration number, email address and any message are optional too.</p>
                    <p>Our team can also add and change bookings. These can hold the same details, plus whether the vehicle rolls, the number of passengers, the job price, its status, and its date or requested time. While our team adds a booking in our admin system, an unfinished copy is kept in their browser. It stays there, even after the browser is closed, until the booking is saved, or the copy is emptied or deleted.</p>
                    <p>We also use your IP address to limit how many booking requests, saves of unfinished details and vehicle lookups can be sent from one connection.</p>

                    <h2 style={{ marginTop: '30px' }}>If You Don&rsquo;t Finish a Booking</h2>
                    <p>Once you enter a valid phone number in the booking form, we save that number and the other details you fill in, even if you don&rsquo;t send the form. This can be your name, email address, pickup and drop-off locations, service type, vehicle details, registration number and message. We save them shortly after you stop typing or change step, and we try once more when you leave the page. We don&rsquo;t save your IP address, browser details or tracking IDs with them.</p>
                    <p>We save these details so we can call or message you about this recovery if you don&rsquo;t finish. Our team can see them in our admin system. If nothing changes for about 10 minutes and we haven&rsquo;t received your booking, our system may also email them to us using our email service. Before it does, it checks whether a newer booking has the same phone number. If one does, it doesn&rsquo;t send the email. We don&rsquo;t send you automatic messages.</p>
                    <p>When your booking is saved, we remove the unfinished copy. Otherwise, our team stops seeing it 30 days after its last change. It is then deleted the next time any unfinished booking is saved or our team opens the list, so it may stay stored for longer than 30 days. This doesn&rsquo;t delete any email already sent to us. After we remove unfinished details, we keep a random reference and a time, but none of your details, so that a late save can&rsquo;t bring them back.</p>

                    <h2 style={{ marginTop: '30px' }}>Backups</h2>
                    <p>Backups can keep copies of any of this information for longer, including after it has been deleted or has expired.</p>

                    <h2 style={{ marginTop: '30px' }}>How We Use Your Information</h2>
                    <p>We use your information to provide the recovery services you ask for and to contact you about them.</p>

                    <h2 style={{ marginTop: '30px' }}>Other Services We Use</h2>
                    <ul>
                        <li><strong>postcodes.io:</strong> as you type a pickup or drop-off location, your browser sends that text to postcodes.io to suggest places. This happens before you send the form.</li>
                        <li><strong>DVLA and DVSA:</strong> if you choose &ldquo;Find vehicle&rdquo;, or our team looks up your vehicle, we send the registration number to the DVLA. We may also send it to the DVSA&rsquo;s MOT history service to find the model. We save the vehicle details we find so we can reuse them. They expire after 24 hours and are then deleted automatically.</li>
                        <li><strong>Email:</strong> booking requests, and some unfinished ones, are sent to us using an email service.</li>
                        <li><strong>Google Maps:</strong> our team may use Google Maps to look up locations and distances for a job. When they look up a distance in our mobile app, we save the two places and the result so we can reuse them. They expire after one hour and are then deleted automatically. Some pages also show a Google map, which your browser loads from Google.</li>
                        <li><strong>Google Analytics:</strong> our public pages load Google Analytics, which measures how the site is used.</li>
                        <li><strong>Smartlook:</strong> our public pages load Smartlook after your first tap, click, key press or scroll, or after 10 seconds. It records how visitors use the site, including the booking form. We use Smartlook&rsquo;s masking setting on the form, which is meant to hide what&rsquo;s in it.</li>
                    </ul>

                    <h2 style={{ marginTop: '30px' }}>Data Security</h2>
                    <p>We implement appropriate technical and organizational measures to protect your personal data against unauthorized or unlawful processing.</p>
                </>
            }
        />
    );
}
