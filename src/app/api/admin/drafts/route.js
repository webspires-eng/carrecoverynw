import { NextResponse } from 'next/server';
import { adminGuard } from '@/lib/adminSession';
import { listDrafts } from '@/lib/bookingDrafts';

export const dynamic = 'force-dynamic';   // never cache customer data

// GET unfinished bookings, newest first
export async function GET(request) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    try {
        return NextResponse.json({ success: true, ...(await listDrafts()) });
    } catch (error) {
        console.error('Drafts GET error:', error);
        return NextResponse.json({ success: false, error: 'Could not load unfinished bookings.' }, { status: 500 });
    }
}
