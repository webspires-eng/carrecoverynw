import { NextResponse, after } from 'next/server';
import { ObjectId } from 'mongodb';
import { areaRedirectError } from '@/lib/areaRedirects';
import { connectToDatabase } from '@/lib/db';
import { logActivity } from '@/lib/logger';
import { refreshAreaCaches, runPublishPipeline } from '@/lib/publishPipeline';
import { adminGuard } from '@/lib/adminSession';

// GET single area by ID
export async function GET(request, { params }) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    try {
        const { id } = await params;
        if (!ObjectId.isValid(id)) {
            return NextResponse.json({ success: false, error: 'Invalid area id' }, { status: 400 });
        }

        const { db } = await connectToDatabase();
        const area = await db.collection('areas').findOne({ _id: new ObjectId(id) });

        if (!area) {
            return NextResponse.json({ success: false, error: 'Area not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, data: { ...area, id: area._id.toString() } });
    } catch (error) {
        console.error('Database error:', error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}

// PUT update area
export async function PUT(request, { params }) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    try {
        const { id } = await params;
        if (!ObjectId.isValid(id)) {
            return NextResponse.json({ success: false, error: 'Invalid area id' }, { status: 400 });
        }
        const body = await request.json();

        const allowedFields = [
            'slug', 'name', 'county', 'region', 'meta_title', 'meta_description',
            'h1_title', 'intro_text', 'latitude', 'longitude', 'postcode_prefix',
            'nearby_areas', 'major_roads', 'custom_services', 'custom_faqs', 'custom_recoveries', 'is_active', 'bottom_content'
        ];

        const updateData = {};
        for (const field of allowedFields) {
            if (body[field] !== undefined) {
                updateData[field] = body[field];
            }
        }

        // Default is_active to true if not provided
        if (body.is_active === undefined) {
            updateData.is_active = true;
        }

        if (Object.keys(updateData).length === 0) {
            return NextResponse.json({ success: false, error: 'No fields to update' }, { status: 400 });
        }

        const { db } = await connectToDatabase();

        // Read previous state for the redirect check, transition detection and audit log.
        const previous = await db
            .collection('areas')
            .findOne({ _id: new ObjectId(id) }, { projection: { is_active: 1, slug: 1 } });

        // A redirected slug can't be switched on or given to another area. The
        // edit form sends no is_active, so any save from it would switch one on.
        // Changes that keep one switched off are fine.
        const newSlug = updateData.slug ?? previous?.slug;
        const redirectError = areaRedirectError(newSlug);
        if (redirectError && (updateData.is_active !== false || newSlug !== previous?.slug)) {
            return NextResponse.json({ success: false, error: redirectError }, { status: 409 });
        }

        // Check for duplicate slug or name if they are being updated
        if (body.slug || body.name) {
            const existing = await db.collection('areas').findOne({
                $and: [
                    { _id: { $ne: new ObjectId(id) } },
                    { $or: [body.slug ? { slug: body.slug } : {}, body.name ? { name: body.name } : {}] }
                ]
            });

            if (existing) {
                const duplicateField = (existing.slug === body.slug) ? 'slug' : 'name';
                return NextResponse.json({
                    success: false,
                    error: `Another area with this ${duplicateField} already exists (${existing[duplicateField]})`
                }, { status: 409 });
            }
        }

        const wasInactive = previous ? previous.is_active === false : false;
        const nowActive = updateData.is_active === true;

        await db.collection('areas').updateOne(
            { _id: new ObjectId(id) },
            { $set: { ...updateData, updated_at: new Date() } }
        );

        const updatedArea = await db
            .collection('areas')
            .findOne({ _id: new ObjectId(id) }, { projection: { slug: 1, name: 1 } });

        // Refresh before replying, whether the area is on or off, so a switched-off
        // page or the old address of a renamed one stops being served.
        refreshAreaCaches([previous?.slug, updatedArea?.slug]);

        // Fire the full internal-linking pipeline on ANY save of an active area.
        // Re-saves re-trigger linking so neighbour relationships stay current
        // when lat/lng or other fields change. after() runs it once the reply
        // has been sent. Without it, Next drops any cache refresh the pipeline
        // asks for after this handler returns.
        if (nowActive && updatedArea?.slug) {
            console.log('[PUBLISH HOOK] Triggered for:', updatedArea.slug);
            after(() => runPublishPipeline(updatedArea.slug).catch((err) => {
                console.error('[PUBLISH HOOK] Pipeline failed for', updatedArea.slug, err);
            }));
        }

        if (updatedArea?.slug) {
            await logActivity('AREA_UPDATED', {
                id,
                slug: updatedArea.slug,
                name: updatedArea.name,
                published: wasInactive && nowActive,
                pipelineQueued: nowActive,
            }, 'success');
        } else {
            await logActivity('AREA_UPDATED', { id }, 'success');
        }

        return NextResponse.json({
            success: true,
            message: 'Area updated successfully',
            publishPipelineQueued: nowActive,
        });
    } catch (error) {
        console.error('Database error:', error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}

// DELETE area
export async function DELETE(request, { params }) {
    const denied = await adminGuard(request);
    if (denied) return denied;

    try {
        const { id } = await params;
        if (!ObjectId.isValid(id)) {
            return NextResponse.json({ success: false, error: 'Invalid area id' }, { status: 400 });
        }

        const { db } = await connectToDatabase();
        const areaToDelete = await db.collection('areas').findOne({ _id: new ObjectId(id) }, { projection: { slug: 1, name: 1 } });
        await db.collection('areas').deleteOne({ _id: new ObjectId(id) });

        if (areaToDelete) {
            refreshAreaCaches([areaToDelete.slug]);
            await logActivity('AREA_DELETED', { id, slug: areaToDelete.slug, name: areaToDelete.name }, 'success');
        } else {
            await logActivity('AREA_DELETED', { id }, 'success');
        }

        return NextResponse.json({ success: true, message: 'Area deleted successfully' });
    } catch (error) {
        console.error('Database error:', error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}
