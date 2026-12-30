import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCorsHeaders } from '@/utils/apiHelpers';
import { CHUTI_COLUMNS } from '@/utils/dbColumns';

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

export async function POST(request: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json(
        { error: 'Server configuration error: missing credentials' },
        { status: 500, headers: getCorsHeaders(request) }
      );
    }

    // 1. Authenticate supervisor/admin
    const authHeader = request.headers.get('Authorization');
    const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);
    const token = bearerMatch?.[1]?.trim();
    if (!token) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing or malformed Authorization header' },
        { status: 401, headers: getCorsHeaders(request) }
      );
    }

    const supabaseWithAuth = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: { user }, error: authError } = await supabaseWithAuth.auth.getUser(token);

    if (authError || !user) {
      console.error('[AddLeave Route] Auth verification failed:', authError?.message || 'No user session', 'Token parts count:', token ? token.split('.').length : 0);
      return NextResponse.json(
        { error: 'Unauthorized: Invalid token' },
        { status: 401, headers: getCorsHeaders(request) }
      );
    }

    // Fetch through the caller-scoped client so RLS remains part of enforcement.
    const { data: requesterProfile, error: rpError } = await supabaseWithAuth
      .from('profiles')
      .select('id, role, has_chuti_access')
      .eq('id', user.id)
      .single();

    if (rpError || !requesterProfile) {
      return NextResponse.json(
        { error: 'Forbidden: Profile not found' },
        { status: 403, headers: getCorsHeaders(request) }
      );
    }

    const isSuperadmin = requesterProfile.role === 'superadmin';
    const isSupervisor = requesterProfile.role === 'supervisor';
    // Superadmin inherits all admin capability.
    const isAdmin = requesterProfile.role === 'admin' || isSuperadmin;

    if (!isSupervisor && !isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: Access denied' },
        { status: 403, headers: getCorsHeaders(request) }
      );
    }

    if (!isSuperadmin && requesterProfile.has_chuti_access === false) {
      return NextResponse.json(
        { error: 'Forbidden: Leave workspace is disabled for your account' },
        { status: 403, headers: getCorsHeaders(request) }
      );
    }

    // 2. Parse payload safely
    const body = await request.json().catch(() => null);
    const insertData = body && typeof body === 'object' ? (body as Record<string, unknown>).insertData : null;
    if (!insertData || !Array.isArray(insertData) || insertData.length === 0 || insertData.length > 100) {
      return NextResponse.json(
        { error: 'Bad Request: insertData must contain between 1 and 100 records' },
        { status: 400, headers: getCorsHeaders(request) }
      );
    }

    // 3. Sanitize & Validate payload: whitelist only allowed fields to prevent injection
    //    of security-sensitive values (status, admin_edit_status, is_edited, etc.)
    const allowedLeaveTypes = new Set(['Short Leave', 'Early Leave', 'Late Join', 'Full Leave', 'Overtime']);
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

    const sanitizedRecords = [];
    for (const rawItem of insertData) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        return NextResponse.json(
          { error: 'Bad Request: Each record must be an object' },
          { status: 400, headers: getCorsHeaders(request) }
        );
      }
      const item = rawItem as Record<string, unknown>;
      if (typeof item.user_id !== 'string' || !uuidRegex.test(item.user_id)) {
        return NextResponse.json(
          { error: 'Bad Request: Missing or invalid user_id' },
          { status: 400, headers: getCorsHeaders(request) }
        );
      }
      if (typeof item.leave_type !== 'string' || !allowedLeaveTypes.has(item.leave_type)) {
        return NextResponse.json(
          { error: 'Bad Request: Invalid leave_type' },
          { status: 400, headers: getCorsHeaders(request) }
        );
      }
      if (typeof item.date !== 'string' || !isoDateRegex.test(item.date)) {
        return NextResponse.json(
          { error: 'Bad Request: Missing or invalid date (expected YYYY-MM-DD)' },
          { status: 400, headers: getCorsHeaders(request) }
        );
      }
      if (item.comment != null && (typeof item.comment !== 'string' || item.comment.length > 2000)) {
        return NextResponse.json(
          { error: 'Bad Request: Invalid comment' },
          { status: 400, headers: getCorsHeaders(request) }
        );
      }

      sanitizedRecords.push({
        user_id: item.user_id,
        date: item.date,
        leave_type: item.leave_type,
        adjustment: Boolean(item.adjustment),
        adjusted_hour: typeof item.adjusted_hour === 'string' ? item.adjusted_hour : null,
        sign_in_time: typeof item.sign_in_time === 'string' ? item.sign_in_time : null,
        sign_out_time: typeof item.sign_out_time === 'string' ? item.sign_out_time : null,
        leave_hour: typeof item.leave_hour === 'string' ? item.leave_hour : null,
        reserve_holiday: typeof item.reserve_holiday === 'string' ? item.reserve_holiday : null,
        adjust_short_leave: Boolean(item.adjust_short_leave),
        comment: typeof item.comment === 'string' ? item.comment : null,
        bulk_id: typeof item.bulk_id === 'string' && uuidRegex.test(item.bulk_id) ? item.bulk_id : null,
        // Server-enforced fields — NOT user-controllable:
        status: isAdmin ? 'approved' : 'approved_by_supervisor',
        reserve_adjustment_status: 'none',
        admin_edit_status: 'none',
        is_edited: false,
      });
    }

    // 4. Insert as the authenticated caller. RLS and the write-validation
    // trigger enforce every target row; a bad row rolls back the full batch.
    const { data: insertedData, error: insertError } = await supabaseWithAuth
      .from('chuti')
      .insert(sanitizedRecords)
      .select(CHUTI_COLUMNS);

    if (insertError) {
      console.error('[AddLeave Route] Database insert error:', insertError);
      const isClientRejection = insertError.code === '42501' || insertError.code === 'P0001' || insertError.code?.startsWith('23');
      return NextResponse.json(
        { error: isClientRejection ? insertError.message : 'Failed to insert leave records' },
        { status: isClientRejection ? 400 : 500, headers: getCorsHeaders(request) }
      );
    }

    return NextResponse.json(
      { success: true, data: insertedData },
      { status: 200, headers: getCorsHeaders(request) }
    );

  } catch (err: unknown) {
    console.error('[AddLeave Route] Unexpected API error:', err);
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500, headers: getCorsHeaders(request) }
    );
  }
}
