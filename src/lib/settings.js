import { cache } from 'react';
import { toInternationalPhone } from '@/lib/bookingInput';
import { connectToDatabase } from '@/lib/db';

// Every setting public pages use, with the value shown when nothing usable is
// stored. The layout sends all of these to the browser, and GET /api/settings
// gives them to anyone, so this is the full public list. Never add a private
// setting. Mail settings are read separately, in lib/email.js.
const PUBLIC_DEFAULTS = {
    business_name: 'Car Recovery UK',
    phone: '07882507772',
    whatsapp: '447882507772',
    favicon: '/truckicon.png'
};

// Spaces and invisible marks, such as zero-width spaces, don't count as text.
const isText = (value) => typeof value === 'string' && /[^\s\p{Cf}]/u.test(value);

// Pages build call links from this text by removing its spaces, so what is left
// must dial the number. Text that does is kept as it is. A real number written
// another way, such as "+44 (0)7882 507772", is rewritten so its link works.
function usablePhone(value) {
    const number = toInternationalPhone(value);
    if (!number) return null;
    const national = number.replace(/^\+44/, '0');
    const link = value.replace(/\s+/g, '');
    const dialled = link.replace(/[().-]/g, '');
    const works = /^\+?[\d().-]+$/.test(link)
        && [number, national, number.replace('+', '00')].includes(dialled);
    return works ? value : national;
}

// wa.me links need the country code and digits only. Saving in admin removes
// the "+", so the digits of a number outside the UK are also tried with one.
function usableWhatsapp(value) {
    const number = toInternationalPhone(value)
        || (/^\d+$/.test(value) ? toInternationalPhone(`+${value}`) : null);
    return number && number.slice(1);
}

/** Public settings from the stored rows. Unusable values get the default. */
export function publicSettings(rows) {
    const settings = { ...PUBLIC_DEFAULTS };
    for (const { setting_key: key, setting_value: value } of rows) {
        if (!Object.hasOwn(PUBLIC_DEFAULTS, key) || !isText(value)) continue;
        const usable = key === 'phone' ? usablePhone(value)
            : key === 'whatsapp' ? usableWhatsapp(value)
                : value;
        if (usable) settings[key] = usable;
    }
    return settings;
}

// cache(): per-render-pass memoization. Several server components on a page
// call getSettings() independently; this dedupes them to one DB read per page
// render without introducing any staleness across requests.
export const getSettings = cache(async function getSettings() {
    try {
        const { db } = await connectToDatabase();
        return publicSettings(await db.collection('settings').find({}).toArray());
    } catch (error) {
        console.error('Database error fetching settings:', error.message || error);
        return publicSettings([]);
    }
});
