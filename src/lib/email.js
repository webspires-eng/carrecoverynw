import nodemailer from 'nodemailer';
import { connectToDatabase } from '@/lib/db';
import { phoneLinks, toText } from '@/lib/bookingInput';

/**
 * Mail settings: the admin Settings page (settings collection) wins, the
 * server's env vars fill any blank. Read on every send so a change in the
 * admin takes effect straight away, with no rebuild or restart.
 * `envOnly` skips the database, for when it is down.
 */
export async function getMailConfig({ envOnly = false } = {}) {
    let saved = {};
    if (!envOnly) try {
        const { db } = await connectToDatabase();
        const rows = await db.collection('settings')
            .find({ setting_key: { $in: ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'booking_email'] } })
            .toArray();
        rows.forEach(r => { if (r.setting_value) saved[r.setting_key] = String(r.setting_value); });
    } catch (error) {
        console.error('[Email] Could not read mail settings, using env:', error.message);
    }

    const port = parseInt(saved.smtp_port || process.env.SMTP_PORT || '2525', 10) || 2525;
    return {
        host: saved.smtp_host || process.env.SMTP_HOST,
        port,
        user: saved.smtp_user || process.env.SMTP_USER,
        pass: saved.smtp_pass || process.env.SMTP_PASS,
        from: saved.smtp_from || process.env.SMTP_FROM,
        to: saved.booking_email || process.env.BOOKING_EMAIL,
    };
}

function createTransport(cfg) {
    return nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.port === 465, // 465 = TLS from the start; 587/2525 upgrade with STARTTLS
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
        dnsTimeout: 10000,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
    });
}

const BRAND = {
    name: 'Car Recovery UK',
    domain: 'cartowingnearme.co.uk',
    adminUrl: 'https://www.cartowingnearme.co.uk/admin/bookings',
    primary: '#012169',
    primaryDark: '#001140',
    accent: '#ed4705',
    whatsapp: '#25d366',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const NOT_SAVED_NOTE = 'This booking could not be saved normally and may not be in the admin. Please keep this email.';

const UNFINISHED_NOTE = 'This is not a confirmed booking. The customer started the booking form, but we have not received a finished booking. These are the details saved so far.';

// Fields the templates treat as text. Anything else would make them throw.
const TEXT_FIELDS = [
    'name', 'phone', 'email', 'pickupLocation', 'dropoffLocation', 'serviceType',
    'registrationNumber', 'vehicleMake', 'vehicleModel', 'message',
];

function buildHtml(booking, { resend = false, notSaved = false, unfinished = false } = {}) {
    const eyebrow = unfinished ? 'Not a confirmed booking' : resend ? 'Booking resent' : 'New booking';
    const heading = unfinished ? 'Unfinished booking' : booking.serviceType || 'Recovery request';
    const note = unfinished ? UNFINISHED_NOTE : notSaved ? NOT_SAVED_NOTE : '';
    const { tel, whatsapp } = phoneLinks(booking.phone);
    const formattedDate = new Date(booking.created_at || Date.now()).toLocaleString('en-GB', {
        day: 'numeric', month: 'long', year: 'numeric',
        hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London',
    });
    const bookingId = booking.id || booking._id || '';
    const shortId = bookingId ? `#${String(bookingId).slice(-6).toUpperCase()}` : '';

    const row = (label, value) => `
        <tr>
            <td style="padding:14px 0;border-bottom:1px solid #eef0f4;color:#64748b;font-size:13px;font-weight:600;width:130px;vertical-align:top;">${esc(label)}</td>
            <td style="padding:14px 0;border-bottom:1px solid #eef0f4;color:#0f172a;font-size:14px;font-weight:500;vertical-align:top;">${value}</td>
        </tr>
    `;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(eyebrow)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Arial,sans-serif;color:#0f172a;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f4f6fb;padding:32px 16px;">
  <tr><td align="center">

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,0.06);">

      <!-- HERO -->
      <tr>
        <td style="background:linear-gradient(135deg,${BRAND.primary} 0%,${BRAND.primaryDark} 100%);padding:34px 32px 30px;color:#ffffff;">
          <div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${BRAND.accent};margin-bottom:14px;">${esc(eyebrow)}</div>
          <h1 style="margin:0 0 10px;font-size:26px;line-height:1.2;font-weight:800;color:#ffffff;">${esc(heading)}</h1>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              ${shortId ? `<td style="padding-right:14px;color:rgba(255,255,255,0.75);font-size:13px;font-weight:500;">Ref ${esc(shortId)}</td>` : ''}
              <td style="color:rgba(255,255,255,0.75);font-size:13px;font-weight:500;">${esc(formattedDate)}</td>
            </tr>
          </table>
        </td>
      </tr>

      ${note ? `<tr><td style="padding:16px 32px;background:#fef2f2;color:#b91c1c;font-size:14px;font-weight:700;">${esc(note)}</td></tr>` : ''}

      <!-- DETAILS TABLE -->
      <tr>
        <td style="padding:8px 32px 8px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
            ${unfinished && booking.serviceType ? row('Service', esc(booking.serviceType)) : ''}
            ${row('Name', esc(booking.name || 'Not given'))}
            ${row('Phone', tel ? `<a href="${esc(tel)}" style="color:${BRAND.primary};text-decoration:none;font-weight:600;">${esc(booking.phone)}</a>` : esc(booking.phone))}
            ${booking.email ? row('Email', `<a href="mailto:${esc(booking.email)}" style="color:${BRAND.primary};text-decoration:none;">${esc(booking.email)}</a>`) : ''}
            ${row('Pickup', `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#eef4ff;color:${BRAND.primary};font-weight:600;font-size:13px;">${esc(booking.pickupLocation || 'Not given')}</span>`)}
            ${booking.dropoffLocation ? row('Drop-off', esc(booking.dropoffLocation)) : ''}
            ${booking.registrationNumber ? row('Reg', `<span style="font-family:'Courier New',monospace;background:#fbbf24;color:#0f172a;padding:3px 10px;border-radius:4px;font-weight:700;letter-spacing:1.5px;">${esc(booking.registrationNumber.toUpperCase())}</span>`) : ''}
            ${(booking.vehicleMake || booking.vehicleModel) ? row('Vehicle', esc([booking.vehicleMake, booking.vehicleModel].filter(Boolean).join(' '))) : ''}
            ${booking.isRolling === 'no' ? row('Rolling', `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:#fef2f2;color:#dc2626;font-weight:700;font-size:12px;">NOT ROLLING</span>`) : booking.isRolling === 'yes' ? row('Rolling', 'Yes') : ''}
            ${booking.passengers != null ? row('Passengers', esc(String(booking.passengers))) : ''}
            ${booking.message ? row('Notes', `<span style="color:#475569;line-height:1.55;">${esc(booking.message)}</span>`) : ''}
          </table>
        </td>
      </tr>

      <!-- CTA ROW -->
      <tr>
        <td style="padding:24px 32px 8px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
            <tr>
              <td style="padding:0 6px 10px 0;width:34%;">
                <a href="${BRAND.adminUrl}" style="display:block;text-align:center;background:${BRAND.primary};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 8px;border-radius:8px;">Open admin</a>
              </td>
              ${tel ? `<td style="padding:0 6px 10px;width:33%;">
                <a href="${esc(tel)}" style="display:block;text-align:center;background:#ffffff;color:${BRAND.primary};text-decoration:none;font-weight:700;font-size:14px;padding:11px 8px;border-radius:8px;border:2px solid ${BRAND.primary};">Call customer</a>
              </td>
              <td style="padding:0 0 10px 6px;width:33%;">
                <a href="${esc(whatsapp)}" style="display:block;text-align:center;background:${BRAND.whatsapp};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 8px;border-radius:8px;">WhatsApp</a>
              </td>` : ''}
            </tr>
          </table>
        </td>
      </tr>

      <!-- META FOOTER -->
      ${booking.source_path || booking.page_title ? `
      <tr>
        <td style="padding:18px 32px 22px;color:#94a3b8;font-size:12px;line-height:1.6;border-top:1px solid #eef0f4;">
          ${booking.page_title ? `<div style="color:#64748b;font-weight:600;">${esc(booking.page_title)}</div>` : ''}
          ${booking.source_path ? `<div>${esc(booking.source_path)}</div>` : ''}
        </td>
      </tr>` : ''}

      <!-- BRAND STRIP -->
      <tr>
        <td style="background:${BRAND.primaryDark};padding:18px 32px;text-align:center;">
          <div style="color:#ffffff;font-weight:700;font-size:14px;letter-spacing:0.3px;">${esc(BRAND.name)}</div>
          <a href="https://${BRAND.domain}" style="color:rgba(255,255,255,0.7);font-size:12px;text-decoration:none;">${esc(BRAND.domain)}</a>
        </td>
      </tr>

    </table>

  </td></tr>
</table>
</body>
</html>`;
}

function buildText(booking, { resend = false, notSaved = false, unfinished = false } = {}) {
    const eyebrow = unfinished ? 'UNFINISHED BOOKING' : resend ? 'BOOKING RESENT' : 'NEW BOOKING';
    const note = unfinished ? UNFINISHED_NOTE : notSaved ? NOT_SAVED_NOTE : null;
    const { tel, whatsapp } = phoneLinks(booking.phone);
    const formattedDate = new Date(booking.created_at || Date.now()).toLocaleString('en-GB', { timeZone: 'Europe/London' });
    const lines = [
        eyebrow,
        '======================',
        note,
        '',
        `Service: ${booking.serviceType || '-'}`,
        `Date:    ${formattedDate}`,
        '',
        `Name:    ${booking.name || 'Not given'}`,
        `Phone:   ${booking.phone}${tel ? `  (${tel})` : ''}`,
        booking.email ? `Email:   ${booking.email}` : null,
        '',
        `Pickup:  ${booking.pickupLocation || 'Not given'}`,
        booking.dropoffLocation ? `Dropoff: ${booking.dropoffLocation}` : null,
        '',
        booking.registrationNumber ? `Reg:     ${booking.registrationNumber.toUpperCase()}` : null,
        (booking.vehicleMake || booking.vehicleModel)
            ? `Vehicle: ${[booking.vehicleMake, booking.vehicleModel].filter(Boolean).join(' ')}`
            : null,
        booking.isRolling ? `Rolling: ${booking.isRolling === 'no' ? 'NO — needs skates/dollies' : 'Yes'}` : null,
        booking.passengers != null ? `Pax:     ${booking.passengers}` : null,
        booking.message ? `Notes:   ${booking.message}` : null,
        '',
        whatsapp ? `WhatsApp: ${whatsapp}` : null,
        `Admin:    ${BRAND.adminUrl}`,
        '',
        `— ${BRAND.name} · ${BRAND.domain}`,
    ].filter(Boolean);
    return lines.join('\n');
}

// Why an email failed, as a short code that is safe to store. The mail
// server's own message can include account details, so it stays in the log.
function failureReason(error) {
    if (error?.code === 'EAUTH') return 'auth';
    if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ETLS'].includes(error?.code)) return 'connection';
    if (['EENVELOPE', 'EMESSAGE'].includes(error?.code)) return 'rejected';
    return 'other';
}

/**
 * Email the office about a booking. Never throws.
 *
 * @param {object} booking
 * @param {{ resend?: boolean, envOnly?: boolean, notSaved?: boolean, unfinished?: boolean,
 *           messageKey?: string }} [options]
 *        `envOnly` ignores saved settings, `notSaved` warns that the booking may
 *        not be in the admin, `unfinished` marks a form that wasn't sent, and every
 *        email with the same `messageKey` gets the same Message-ID.
 * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
 *          ok means the mail server accepted it, not that it reached the inbox.
 */
export async function sendBookingEmail(booking, options = {}) {
    const { resend = false, envOnly = false, notSaved = false, unfinished = false, messageKey } = options;

    try {
        const cfg = await getMailConfig({ envOnly });
        const { to, from } = cfg;
        if (!to || !from || !cfg.host) {
            console.error('[Email] Missing SMTP host, from address or notification address');
            return { ok: false, reason: 'not-configured' };
        }

        const safe = { ...booking };
        for (const field of TEXT_FIELDS) safe[field] = toText(booking[field]);

        const pickup = safe.pickupLocation || 'no location';
        const prefix = (resend ? '[Resend] ' : '') + (notSaved ? '[Not saved] ' : '');
        const info = await createTransport(cfg).sendMail({
            from: `"${BRAND.name} Bookings" <${from}>`,
            to,
            subject: unfinished
                ? `Unfinished booking — ${safe.name || safe.phone} (${pickup})`
                : `${prefix}${safe.serviceType || 'Booking'} — ${safe.name} (${pickup})`,
            text: buildText(safe, { resend, notSaved, unfinished }),
            html: buildHtml(safe, { resend, notSaved, unfinished }),
            ...(messageKey ? { messageId: `<booking-${messageKey}@${BRAND.domain}>` } : {}),
        });
        if (!info?.accepted?.length) {
            console.error('[Email] The mail server accepted no recipients');
            return { ok: false, reason: 'rejected' };
        }
        console.log('[Email] Booking notification accepted by the mail server');
        return { ok: true };
    } catch (error) {
        console.error('[Email] Failed to send booking notification:', error.message);
        return { ok: false, reason: failureReason(error) };
    }
}

/** Sends a short test message with the saved settings. Used by the admin Settings page. */
export async function sendTestEmail() {
    const cfg = await getMailConfig();
    if (!cfg.host || !cfg.from || !cfg.to) {
        return { ok: false, error: 'Fill in the SMTP host, the from address and the notification address first.' };
    }
    try {
        await createTransport(cfg).sendMail({
            from: `"${BRAND.name} Bookings" <${cfg.from}>`,
            to: cfg.to,
            subject: `Test email from ${BRAND.domain}`,
            text: `This is a test from the Settings page of ${BRAND.domain}. If you can read it, booking emails will arrive at this address.`,
        });
        return { ok: true, to: cfg.to };
    } catch (error) {
        console.error('[Email] Test email failed:', error.message);
        return { ok: false, error: error.message };
    }
}
