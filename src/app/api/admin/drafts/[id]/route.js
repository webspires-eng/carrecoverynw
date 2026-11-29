import { NextResponse } from 'next/server';
import { adminGuard } from '@/lib/adminSession';
import { isRequestId } from '@/lib/bookingInput';
import { deleteDraft, markDraftContacted } from '@/lib/bookingDrafts';

async function change(params, action) {
    try {
        const { id } = await params;
        if (isRequestId(id) && await action(id)) return NextResponse.json({ success: true });
        return NextResponse.json(
            { success: false, error: 'This unfinished booking no longer exists. The customer may have finished it.' },
            { status: 404 }
        );
    } catch (error) {
        console.error('Draft change error:', error);
        return NextResponse.json({ success: false, error: 'Could not save the change. Please try again.' }, { status: 500 });
    }
}

// PATCH marks the customer as contacted
export async function PATCH(request, { params }) {
    const denied = await adminGuard(request);
    if (denied) return denied;
    return change(params, markDraftContacted);
}

// DELETE permanently removes the saved details
export async function DELETE(request, { params }) {
    const denied = await adminGuard(request);
    if (denied) return denied;
    return change(params, deleteDraft);
}
