import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/adminSession';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp, readJsonObject } from '@/lib/requestGuards';
import { isPlausibleRegistration, lookupVehicle, normalizeRegistration } from '@/lib/vehicleLookup';

// Vehicle lookup for the booking form and the admin page. Customers can always
// type the make and model instead, so a failure here never blocks a booking.

const MAX_BODY_BYTES = 1024;

// Per IP, and generous because mobile customers share addresses.
const LOOKUP_LIMIT = { max: 60, windowMs: 10 * 60 * 1000 };

function refuse(code, message, status, headers = {}) {
    return NextResponse.json({ success: false, code, message }, { status, headers });
}

export async function POST(request) {
    try {
        const ip = (await getAdminSession(request)) ? null : clientIp(request);
        if (ip) {
            const limit = checkRateLimit(`dvla:${ip}`, LOOKUP_LIMIT);
            if (!limit.ok) {
                return refuse('unavailable', 'Too many lookups. Please enter the details yourself.', 429, {
                    'Retry-After': String(limit.retryAfter),
                });
            }
        }

        const read = await readJsonObject(request, MAX_BODY_BYTES);
        if (!read.ok) return refuse('invalid', 'The request could not be read.', read.status);

        const { registrationNumber } = read.body;
        const plate = typeof registrationNumber === 'string' ? normalizeRegistration(registrationNumber) : '';
        if (!isPlausibleRegistration(plate)) {
            return refuse('invalid', 'That does not look like a registration number.', 400);
        }

        const result = await lookupVehicle(plate);
        if (result.status === 'not-found') return refuse('not-found', 'Vehicle not found.', 404);
        if (result.status !== 'ok') return refuse('unavailable', 'Vehicle lookup is unavailable right now.', 503);

        // Both pages expect DVLA's own field names.
        const v = result.data;
        return NextResponse.json({
            success: true,
            data: {
                registrationNumber: v.registration_number,
                make: v.make,
                model: v.model,
                colour: v.colour,
                fuelType: v.fuel_type,
                yearOfManufacture: v.year_of_manufacture,
                engineCapacity: v.engine_capacity,
                taxStatus: v.tax_status,
                motStatus: v.mot_status,
                co2Emissions: result.co2Emissions,
            },
        });
    } catch (error) {
        console.error('DVLA lookup error:', error);
        return refuse('unavailable', 'Vehicle lookup is unavailable right now.', 500);
    }
}
