import type { Handler } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';

const VALID_TYPES = new Set(['tithe', 'faith_promise', 'love_gift', 'pledge']);

type FinancialAction =
    | 'INSERT' | 'create'
    | 'BATCH_CREATE' | 'batch_create'
    | 'UPDATE' | 'update'
    | 'DELETE' | 'delete'
    | 'RESTORE' | 'restore'
    | 'LOCK_PERIOD' | 'lock_period'
    | 'UNLOCK_PERIOD' | 'unlock_period';

const normalizeAction = (action: unknown): string | null => {
    if (typeof action !== 'string') return null;
    switch (action) {
        case 'INSERT':
        case 'create':
            return 'create';
        case 'BATCH_CREATE':
        case 'batch_create':
            return 'batch_create';
        case 'UPDATE':
        case 'update':
            return 'update';
        case 'DELETE':
        case 'delete':
            return 'delete';
        case 'RESTORE':
        case 'restore':
            return 'restore';
        case 'LOCK_PERIOD':
        case 'lock_period':
            return 'lock_period';
        case 'UNLOCK_PERIOD':
        case 'unlock_period':
            return 'unlock_period';
        default:
            return null;
    }
};

export const handler: Handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

    if (!supabaseUrl || !supabaseServiceKey) {
        console.error('Server configuration error: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Server configuration error. Please contact the administrator.' })
        };
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    try {
        const authHeader = event.headers.authorization || event.headers.Authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return { statusCode: 401, body: JSON.stringify({ error: 'Missing or invalid authorization header.' }) };
        }

        const token = authHeader.slice(7).trim();
        const { data: { user }, error: authError } = await supabase.auth.getUser(token);

        if (authError || !user) {
            return { statusCode: 401, body: JSON.stringify({ error: 'Invalid or expired authentication token.' }) };
        }

        // Authorize strictly by authenticated user's UUID in user_roles
        const { data: roleRows, error: roleError } = await supabase
            .from('user_roles')
            .select('role')
            .eq('user_id', user.id)
            .in('role', ['church_administrator', 'treasurer']);

        if (roleError || !roleRows || roleRows.length === 0) {
            return { statusCode: 403, body: JSON.stringify({ error: 'You do not have permission to perform treasury operations.' }) };
        }

        const body = JSON.parse(event.body || '{}') as Record<string, unknown>;
        const action = normalizeAction(body.action as FinancialAction);

        if (!action) {
            return { statusCode: 400, body: JSON.stringify({ error: 'Invalid or unsupported action.' }) };
        }

        let result: unknown = null;

        if (action === 'create') {
            const rawRecords = body.records ? (Array.isArray(body.records) ? body.records : [body.records]) : [];
            if (rawRecords.length === 0) {
                return { statusCode: 400, body: JSON.stringify({ error: 'At least one financial record is required.' }) };
            }

            for (const rec of rawRecords) {
                if (!rec || typeof rec !== 'object') {
                    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid record payload.' }) };
                }
                const r = rec as Record<string, unknown>;
                if ((r.member_id !== null && typeof r.member_id !== 'string') || !r.transaction_date || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.transaction_date)) || !VALID_TYPES.has(String(r.transaction_type))) {
                    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid member_id, transaction_date, or transaction_type.' }) };
                }
                if (!Number.isFinite(Number(r.amount)) || Number(r.amount) <= 0) {
                    return { statusCode: 400, body: JSON.stringify({ error: 'Transaction amount must be greater than 0.' }) };
                }
                if (r.transaction_type === 'pledge' && (typeof r.pledge_purpose !== 'string' || !r.pledge_purpose.trim())) {
                    return { statusCode: 400, body: JSON.stringify({ error: 'Pledge purpose is required for pledge transactions.' }) };
                }
            }

            const override = body.duplicate_override === true;
            const { data, error } = await supabase.rpc('create_financial_records_with_duplicate_audit', {
                p_records: rawRecords,
                p_actor_id: user.id,
                p_duplicate_override: override
            });

            if (error) throw error;
            result = data;
        } else if (action === 'batch_create') {
            const records = body.records;
            if (!Array.isArray(records) || records.length === 0) {
                return { statusCode: 400, body: JSON.stringify({ error: 'Non-empty records array is required for batch_create.' }) };
            }
            const duplicateOverride = body.duplicate_override === true;
            const { data, error } = await supabase.rpc('create_financial_records_with_duplicate_audit', {
                p_records: records,
                p_actor_id: user.id,
                p_duplicate_override: duplicateOverride
            });

            if (error) throw error;
            result = data;
        } else if (action === 'update') {
            const recordId = body.record_id;
            if (typeof recordId === 'string' && recordId.trim()) {
                const memberId = body.member_id;
                const transactionDate = body.transaction_date;
                const transactionType = body.transaction_type;
                const amount = Number(body.amount);
                const pledgePurpose = typeof body.pledge_purpose === 'string' ? body.pledge_purpose : null;

                if ((memberId !== null && typeof memberId !== 'string') || typeof transactionDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(transactionDate) || !VALID_TYPES.has(String(transactionType))) {
                    return { statusCode: 400, body: JSON.stringify({ error: 'Valid record_id, transaction_date, and transaction_type are required.' }) };
                }
                if (!Number.isFinite(amount) || amount <= 0) {
                    return { statusCode: 400, body: JSON.stringify({ error: 'Transaction amount must be greater than 0.' }) };
                }
                if (transactionType === 'pledge' && !pledgePurpose?.trim()) {
                    return { statusCode: 400, body: JSON.stringify({ error: 'Pledge purpose is required for pledge transactions.' }) };
                }

                const { data, error } = await supabase.rpc('update_financial_record_by_id', {
                    p_record_id: recordId,
                    p_member_id: memberId,
                    p_transaction_date: transactionDate,
                    p_transaction_type: transactionType,
                    p_amount: amount,
                    p_pledge_purpose: pledgePurpose,
                    p_payment_method: typeof body.payment_method === 'string' ? body.payment_method : null,
                    p_reference_number: typeof body.reference_number === 'string' ? body.reference_number : null,
                    p_envelope_number: typeof body.envelope_number === 'string' ? body.envelope_number : null,
                    p_actor_id: user.id,
                    p_duplicate_override: body.duplicate_override === true
                });

                if (error) throw error;
                result = data;
                return { statusCode: 200, body: JSON.stringify({ success: true, data: result }) };
            }

            const memberId = body.member_id;
            const originalDate = body.original_date || body.transaction_date;
            const newDate = body.new_date || originalDate;
            const records = body.records;

            if (!memberId || !originalDate || !Array.isArray(records) || records.length === 0) {
                return { statusCode: 400, body: JSON.stringify({ error: 'member_id, original_date, and non-empty records array are required.' }) };
            }

            const { data, error } = await supabase.rpc('update_financial_transaction', {
                p_member_id: memberId,
                p_original_date: originalDate,
                p_new_date: newDate,
                p_records: records,
                p_actor_id: user.id
            });

            if (error) throw error;
            result = data;
        } else if (action === 'delete') {
            const rawRecords = body.records ? (Array.isArray(body.records) ? body.records : [body.records]) : [];
            const targetIds = rawRecords
                .map((r: unknown) => (r && typeof r === 'object' ? (r as Record<string, unknown>).id : null))
                .filter(Boolean);
            const targetMemberId = body.member_id;
            const targetDate = body.transaction_date;
            const singleRecordId = typeof body.record_id === 'string' ? body.record_id : null;

            if (singleRecordId) {
                const { data, error } = await supabase
                    .from('financial_records')
                    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
                    .eq('id', singleRecordId)
                    .is('deleted_at', null)
                    .select('id');

                if (error) throw error;
                if (!data?.length) return { statusCode: 404, body: JSON.stringify({ error: 'Active financial transaction was not found.' }) };
                result = data;
            } else if (targetMemberId && targetDate) {
                const { data, error } = await supabase
                    .from('financial_records')
                    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
                    .eq('member_id', targetMemberId)
                    .eq('transaction_date', targetDate)
                    .is('deleted_at', null);

                if (error) throw error;
                result = data;
            } else if (targetIds.length > 0) {
                const { data, error } = await supabase
                    .from('financial_records')
                    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
                    .in('id', targetIds)
                    .is('deleted_at', null);

                if (error) throw error;
                result = data;
            } else {
                return { statusCode: 400, body: JSON.stringify({ error: 'Missing target records to delete.' }) };
            }
        } else if (action === 'restore') {
            const recordId = typeof body.record_id === 'string' ? body.record_id : null;
            const targetMemberId = body.member_id;
            const targetDate = body.transaction_date;

            if (recordId) {
                const { data, error } = await supabase
                    .from('financial_records')
                    .update({ deleted_at: null, deleted_by: null })
                    .eq('id', recordId)
                    .not('deleted_at', 'is', null)
                    .select('id');

                if (error) throw error;
                if (!data?.length) return { statusCode: 404, body: JSON.stringify({ error: 'Deleted financial transaction was not found.' }) };
                result = data;
            } else if (!targetMemberId || !targetDate) {
                return { statusCode: 400, body: JSON.stringify({ error: 'member_id and transaction_date are required to restore.' }) };
            } else {
                const { data, error } = await supabase
                    .from('financial_records')
                    .update({ deleted_at: null, deleted_by: null })
                    .eq('member_id', targetMemberId)
                    .eq('transaction_date', targetDate)
                    .not('deleted_at', 'is', null);

                if (error) throw error;
                result = data;
            }
        } else if (action === 'lock_period') {
            const year = Number(body.year);
            const month = Number(body.month);

            if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
                return { statusCode: 400, body: JSON.stringify({ error: 'Valid year and month (1-12) are required.' }) };
            }

            const { data, error } = await supabase
                .from('financial_period_locks')
                .upsert(
                    [{ year, month, locked_by: user.id, locked_at: new Date().toISOString(), unlocked_at: null, unlocked_by: null }],
                    { onConflict: 'year,month' }
                );

            if (error) throw error;
            result = data;
        } else if (action === 'unlock_period') {
            const year = Number(body.year);
            const month = Number(body.month);

            if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
                return { statusCode: 400, body: JSON.stringify({ error: 'Valid year and month (1-12) are required.' }) };
            }

            const { data, error } = await supabase
                .from('financial_period_locks')
                .update({ unlocked_at: new Date().toISOString(), unlocked_by: user.id })
                .eq('year', year)
                .eq('month', month)
                .is('unlocked_at', null);

            if (error) throw error;
            result = data;
        }

        return {
            statusCode: 200,
            body: JSON.stringify({ message: 'Success', result })
        };
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
        console.error('Financial write error:', message);

        if (message.includes('Period') && message.includes('is locked')) {
            return {
                statusCode: 409,
                body: JSON.stringify({ error: 'The selected financial period is locked. Please contact the administrator.' })
            };
        }

        if (message.includes('Unauthorized')) {
            return {
                statusCode: 403,
                body: JSON.stringify({ error: 'You do not have permission to perform this action.' })
            };
        }

        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Failed to process financial operation. Please try again.' })
        };
    }
};
