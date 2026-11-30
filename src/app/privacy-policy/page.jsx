import BasicPage from '@/components/BasicPage';
import CookieSettingsButton from '@/components/CookieSettingsButton';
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
                    <p>We also use your IP address to limit how many booking requests, saves of unfinished details, vehicle lookups and, if you allow visit history, visit updates can be sent from one connection.</p>
                    <p>Our web server also keeps access logs for about 2 weeks, to help find faults and protect the site. They hold your IP address, the time, the address requested, the page it was requested from and browser details. If you allow visit history, its updates are in these logs too, but not the details they send. The logs could help show which connection a recent visit came from. We don&rsquo;t use them to do that.</p>

                    <h2 style={{ marginTop: '30px' }}>If You Don&rsquo;t Finish a Booking</h2>
                    <p>Once you enter a valid phone number in the booking form, we save that number and the other details you fill in, even if you don&rsquo;t send the form. This can be your name, email address, pickup and drop-off locations, service type, vehicle details, registration number and message. We save them shortly after you stop typing or change step, and we try once more when you leave the page. We don&rsquo;t save your IP address, browser details or tracking IDs with them.</p>
                    <p>We save these details so we can call or message you about this recovery if you don&rsquo;t finish. Our team can see them in our admin system. If nothing changes for about 10 minutes and we haven&rsquo;t received your booking, our system may also email them to us using our email service. Before it does, it checks whether a newer booking has the same phone number. If one does, it doesn&rsquo;t send the email. We don&rsquo;t send you automatic messages.</p>
                    <p>When your booking is saved, we remove the unfinished copy. Otherwise, our team stops seeing it 30 days after its last change. It is then deleted the next time any unfinished booking is saved or our team opens the list, so it may stay stored for longer than 30 days. This doesn&rsquo;t delete any email already sent to us. After we remove unfinished details, we keep a random reference and a time, but none of your details, so that a late save can&rsquo;t bring them back.</p>

                    <h2 style={{ marginTop: '30px' }}>Cookies and Your Choices</h2>
                    <p>We use the optional tools below to understand how people use our site and improve it. Each one stays off unless you allow it. You can call, message or book whatever you choose.</p>
                    <ul>
                        <li><strong>Visit statistics (Google Analytics):</strong> measures visits and the pages people view. Google gets this information. It uses cookies with names starting <code>_ga</code>, which can last up to 2 years. We tell Google not to use it for advertising.</li>
                        <li><strong>Visit recordings (Smartlook):</strong> records how you move around, tap and scroll, including on the booking form. Smartlook gets these recordings. We use its masking setting on the form, which is meant to hide what&rsquo;s in it. It uses cookies and browser storage with names starting <code>SL_C_</code>, <code>SL_L_</code> and <code>SMARTLOOK_</code>. Smartlook says the ones that identify visits last 13 months. It doesn&rsquo;t say how long your browser may keep data waiting to be sent to it. If you allow it, it loads after your next tap, click, key press or scroll, or after 10 seconds.</li>
                        <li><strong>Visit history (kept by us):</strong> records the kind of place you came from, such as Google, and the hour your visit started. It also records, in order, the pages you view, when you tap Call or WhatsApp, and which booking steps you reach. It can&rsquo;t tell whether a call was answered. It starts when you allow it, so it doesn&rsquo;t include earlier pages. If an address isn&rsquo;t one of our pages, we only record &ldquo;another page&rdquo;.</li>
                    </ul>
                    <p>Visit history doesn&rsquo;t include your name, phone number, IP address, browser details or anything you type, and we don&rsquo;t link it to your booking. It uses a random number for each visit, which changes after a 30-minute gap, or after 12 hours. With few bookings, the hour and pages could still make it possible to work out whose visit it was. We don&rsquo;t use it to do that. Only our team can see it, in our admin system.</p>
                    <p>Our database automatically deletes each visit history 30 days after it starts. In your browser, <code>crnw-journey</code> holds the visit&rsquo;s random number, start and last-used times, last page, where you came from and a count. It stays until you turn visit history off, your choice expires or this site&rsquo;s data is cleared. Your next visit replaces it. We don&rsquo;t record visits if your browser can&rsquo;t save these entries. Your browser also keeps each visit&rsquo;s random number and start time, with a name starting <code>crnw-visit-</code>, so you can have those visits deleted. These are removed when you load a page here after 31 days.</p>
                    <p>We save your choice in your browser as <code>crnw-consent</code>, and ask again after 6 months, or sooner if it has been cleared. Some browsers clear it automatically. If your choice expires, your saved visits are deleted as if you had turned visit history off. You can change it at any time here, or at the bottom of any page: <CookieSettingsButton /></p>
                    <p>If you turn something off, we stop it and remove its cookies and storage from this site in your browser. The page may reload to do this. On the booking form, so you don&rsquo;t lose your details, we pause Google Analytics and Smartlook and remove them when you move to another page. This doesn&rsquo;t delete what Google or Smartlook already has. If you turn off visit history, your browser also asks our server to delete its visits from the last 30 days. It removes each <code>crnw-visit-</code> entry once that visit has been deleted. If that fails, it tries again when you next load a page. If you or your browser have cleared this site&rsquo;s data, or you used another browser or device, we can&rsquo;t tell which of those visits were yours. They are deleted after their 30 days. After we delete a visit this way, we keep its random number and the hour it was deleted for up to 30 days, so a late update can&rsquo;t bring it back.</p>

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
                        <li><strong>Google Analytics and Smartlook:</strong> only if you allow them. See &ldquo;Cookies and Your Choices&rdquo; above.</li>
                    </ul>

                    <h2 style={{ marginTop: '30px' }}>Data Security</h2>
                    <p>We implement appropriate technical and organizational measures to protect your personal data against unauthorized or unlawful processing.</p>
                </>
            }
        />
    );
}
