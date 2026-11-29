import { NextResponse } from 'next/server';
import { areaRedirectError } from '@/lib/areaRedirects';
import { connectToDatabase } from '@/lib/db';
import { logActivity } from '@/lib/logger';
import { refreshAreaCaches } from '@/lib/publishPipeline';
import { requireAdmin } from '@/lib/adminSession';
import { parsePaging, searchRegex } from '@/lib/queryGuards';

// The admin list never shows these, and together they are ~15 KB of the
// ~18 KB an area document weighs. The edit screen loads the full document
// from /api/areas/[id].
const LIST_EXCLUDED_FIELDS = { custom_services: 0, custom_faqs: 0, custom_recoveries: 0 };

// GET all areas
export async function GET(request) {
    // Customer and admin data: signed-in admins only.
    const admin = await requireAdmin(request);
    if (!admin.ok) {
        return NextResponse.json({ success: false, error: admin.error }, { status: admin.status });
    }

    try {
        const { searchParams } = new URL(request.url);
        const { page, limit, offset } = parsePaging(searchParams, { defaultLimit: 50 });
        const regex = searchRegex(searchParams.get('search'));
        const sortBy = searchParams.get('sort_by') || 'created_at';
        const sortOrder = searchParams.get('sort_order') === 'asc' ? 1 : -1;

        const { db } = await connectToDatabase();
        const filter = { is_active: true };

        if (regex) {
            filter.$or = [{ name: regex }, { slug: regex }, { county: regex }];
        }

        const allowedSortFields = ['name', 'created_at', 'updated_at'];
        const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'created_at';

        const [rows, total] = await Promise.all([
            db.collection('areas')
                .find(filter, { projection: LIST_EXCLUDED_FIELDS })
                .sort({ [sortField]: sortOrder })
                .skip(offset)
                .limit(limit)
                .toArray(),
            db.collection('areas').countDocuments(filter)
        ]);

        const data = rows.map(row => ({
            ...row,
            id: row._id.toString()
        }));

        return NextResponse.json({
            success: true,
            data,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        console.error('Database error:', error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}

// POST create new area
export async function POST(request) {
    // This creates a public page: signed-in admins only. Checked before the
    // body is read or the database is used.
    const admin = await requireAdmin(request);
    if (!admin.ok) {
        return NextResponse.json({ success: false, error: admin.error }, { status: admin.status });
    }

    try {
        const body = await request.json();
        const {
            slug,
            name,
            county,
            region = '',
            meta_title,
            meta_description,
            h1_title,
            intro_text,
            latitude,
            longitude,
            postcode_prefix,
            nearby_areas,
            major_roads,
            custom_services,
            custom_faqs,
            custom_recoveries,
            bottom_content
        } = body;

        if (!slug || !name) {
            return NextResponse.json({ success: false, error: 'Slug and name are required' }, { status: 400 });
        }

        const redirectError = areaRedirectError(slug);
        if (redirectError) {
            return NextResponse.json({ success: false, error: redirectError }, { status: 409 });
        }

        const { db } = await connectToDatabase();

        // Check for existing area with same slug or name
        const existing = await db.collection('areas').findOne({
            $or: [{ slug }, { name }]
        });

        if (existing) {
            const duplicateField = (existing.slug === slug) ? 'slug' : 'name';
            return NextResponse.json({
                success: false,
                error: `An area with this ${duplicateField} already exists (${existing[duplicateField]})`
            }, { status: 409 });
        }

        const result = await db.collection('areas').insertOne({
            slug,
            name,
            county: county || null,
            region,
            meta_title: meta_title || `24/7 Car Recovery in ${name} | Car Recovery UK`,
            meta_description: meta_description || `Car recovery services in ${name}. Available 24/7 for breakdowns, accidents, and vehicle transport.`,
            h1_title: h1_title || `24/7 Car Recovery & Emergency Towing in ${name}`,
            intro_text: intro_text || null,
            latitude: latitude || null,
            longitude: longitude || null,
            postcode_prefix: postcode_prefix || null,
            nearby_areas: nearby_areas || [],
            major_roads: major_roads || [],
            custom_services: custom_services || null,
            custom_faqs: custom_faqs || [],
            custom_recoveries: custom_recoveries || null,
            bottom_content: bottom_content || null,
            is_active: true,
            created_at: new Date(),
            updated_at: new Date()
        });

        // Without this, the new page stays a cached 404 and is missing from the lists.
        refreshAreaCaches([slug]);

        await logActivity('AREA_CREATED', { slug, name, region }, 'success');

        return NextResponse.json({ success: true, id: result.insertedId.toString(), message: 'Area created successfully' });
    } catch (error) {
        console.error('Database error:', error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}
