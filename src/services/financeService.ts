import { supabase } from "../lib/supabase";
import type { FinancialRecord, FaithPromiseLedger } from "../types";
import { buildFinancialRecordUpdatePayload, type FinancialRecordUpdate } from "../lib/financialRecordMutations";

/**
 * Fetches financial records within a date range and by deletion status.
 */
export const getFinancialRecords = async (start: string, end: string, activeTab: 'active' | 'deleted' | 'faith_promise'): Promise<any[]> => {
    const runQuery = async (withTreasuryMetadata: boolean): Promise<{ data: any[] | null; error: { message: string } | null }> => {
        let query = supabase
            .from('financial_records')
            .select(withTreasuryMetadata
                ? 'id, member_id, transaction_date, transaction_type, amount, pledge_purpose, payment_method, reference_number, envelope_number, deleted_at, members(first_name, surname, membership_status)'
                : 'id, member_id, transaction_date, transaction_type, amount, pledge_purpose, deleted_at, members(first_name, surname, membership_status)')
            .gte('transaction_date', start)
            .lte('transaction_date', end)
            .order('transaction_date', { ascending: false });

        if (activeTab === 'deleted') query = query.not('deleted_at', 'is', null);
        else query = query.is('deleted_at', null);
        return await query as { data: any[] | null; error: { message: string } | null };
    };

    let { data, error } = await runQuery(true);
    const metadataNotInstalled = error && /payment_method|reference_number|envelope_number/i.test(error.message)
        && /does not exist|schema cache|could not find/i.test(error.message);
    if (metadataNotInstalled) {
        // Keep the ledger readable while the additive Treasury migration is being rolled out.
        const fallback = await runQuery(false);
        data = fallback.data;
        error = fallback.error;
        if (!error) data = (data || []).map((record) => ({
            ...record,
            payment_method: null,
            reference_number: null,
            envelope_number: null
        }));
    }

    if (error) {
        throw new Error(`Failed to fetch financial records: ${error.message}`);
    }
    return data || [];
};

/** Finds same-day candidate records for duplicate warnings before saving. */
export const getFinancialRecordsForDuplicateCheck = async (memberId: string | null, date: string): Promise<any[]> => {
    let query = supabase.from('financial_records')
        .select('id, transaction_type, amount, pledge_purpose')
        .eq('transaction_date', date)
        .is('deleted_at', null);
    query = memberId ? query.eq('member_id', memberId) : query.is('member_id', null);
    const { data, error } = await query;
    if (error) throw new Error(`Failed to check possible duplicate contributions: ${error.message}`);
    return data || [];
};

/**
 * Fetches the latest financial transaction date for an active tab filter.
 */
export const getLatestFinancialTransactionDate = async (
    activeTab: 'active' | 'deleted' | 'faith_promise'
): Promise<string | null> => {
    let query = supabase
        .from('financial_records')
        .select('transaction_date')
        .order('transaction_date', { ascending: false })
        .limit(1);

    if (activeTab === 'deleted') {
        query = query.not('deleted_at', 'is', null);
    } else {
        query = query.is('deleted_at', null);
    }

    const { data, error } = await query;

    if (error) {
        throw new Error(`Failed to fetch latest financial transaction date: ${error.message}`);
    }

    return data?.[0]?.transaction_date || null;
};

/**
 * Fetches all financial records for a given year.
 */
export const getFinancialRecordsByYear = async (year: number, memberId?: string): Promise<any[]> => {
    const rows: any[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
        let query = supabase
            .from("financial_records")
            .select("*, members(*)")
            .is("deleted_at", null)
            .gte("transaction_date", `${year}-01-01`)
            .lte("transaction_date", `${year}-12-31`)
            .order("transaction_date")
            .order("id")
            .range(from, from + pageSize - 1);
        if (memberId && memberId !== 'all') query = query.eq("member_id", memberId);
        const { data, error } = await query;
        if (error) throw new Error(`Failed to fetch financial records: ${error.message}`);
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
    }
    return rows;
};

/** Faith Promise payments explicitly credited to a commitment year, even when paid later. */
export const getFaithPromisePaymentsByCommitmentYear = async (year: number, memberIds: string[]): Promise<any[]> => {
    if (memberIds.length === 0) return [];
    const rows: any[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase
            .from("financial_records")
            .select("id, member_id, transaction_date, transaction_type, amount, faith_promise_year")
            .is("deleted_at", null)
            .eq("transaction_type", "faith_promise")
            .eq("faith_promise_year", year)
            .in("member_id", memberIds)
            .order("transaction_date")
            .order("id")
            .range(from, from + pageSize - 1);
        if (error) throw new Error(`Failed to fetch credited Faith Promise payments: ${error.message}`);
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
    }
    return rows;
};

/**
 * Fetches all period locks for financial records.
 */
export const getFinancialPeriodLocks = async (): Promise<any[]> => {
    const { data, error } = await supabase.from('financial_period_locks').select('*');
    if (error) {
        throw new Error(`Failed to fetch period locks: ${error.message}`);
    }
    return data || [];
};

/**
 * Locks a specific financial period via the centralized financial-write endpoint.
 */
export const lockFinancialPeriod = async (year: number, month: number, _userId?: string): Promise<void> => {
    await submitFinancialMutation('LOCK_PERIOD', { year, month });
};

/**
 * Unlocks a specific financial period via the centralized financial-write endpoint.
 */
export const unlockFinancialPeriod = async (year: number, month: number, _userId?: string): Promise<void> => {
    await submitFinancialMutation('UNLOCK_PERIOD', { year, month });
};

/**
 * Restores a deleted financial record via the centralized financial-write endpoint.
 */
export const restoreFinancialTransaction = async (memberId: string, date: string): Promise<void> => {
    await submitFinancialMutation('RESTORE', { member_id: memberId, transaction_date: date });
};

/** Restores one deleted financial record by its immutable database ID. */
export const restoreFinancialRecord = async (recordId: string): Promise<void> => {
    await submitFinancialMutation('RESTORE', { record_id: recordId });
};

/**
 * Atomically updates a financial transaction for a member and date.
 */
export const updateFinancialTransaction = async (
    memberId: string,
    originalDate: string,
    records: Array<{ transaction_type: string; amount: number; pledge_purpose?: string }>,
    newDate?: string
): Promise<void> => {
    await submitFinancialMutation('UPDATE', {
        member_id: memberId,
        original_date: originalDate,
        new_date: newDate || originalDate,
        records
    });
};

/** Updates one existing transaction by its immutable database ID. */
export const updateFinancialRecord = async (
    recordId: string,
    values: FinancialRecordUpdate
): Promise<any> => {
    const payload = buildFinancialRecordUpdatePayload(recordId, values);
    return submitFinancialMutation('UPDATE', payload);
};

/**
 * Fetches faith promise commitments for multiple members and year.
 */
export const getFaithPromiseCommitmentsByYear = async (year: number, memberIds: string[]): Promise<any[]> => {
    if (memberIds.length === 0) return [];
    const { data, error } = await supabase
        .from("faith_promise_commitments")
        .select("member_id, promised_amount, weeks_committed")
        .eq("year", year)
        .in("member_id", memberIds);

    if (error) {
        throw new Error(`Failed to fetch commitments: ${error.message}`);
    }
    return data || [];
};

/**
 * Fetches faith promise commitments for a single member.
 */
export const getFaithPromiseCommitments = async (memberId: string): Promise<any[]> => {
    const { data, error } = await supabase
        .from('faith_promise_commitments')
        .select('*')
        .eq('member_id', memberId)
        .order('year', { ascending: false });

    if (error) {
        throw new Error(`Failed to fetch faith promise commitments: ${error.message}`);
    }
    return data || [];
};

/**
 * Fetches financial records for a member of type faith_promise.
 */
export const getFaithPromiseGiving = async (memberId: string): Promise<any[]> => {
    const { data, error } = await supabase
        .from('financial_records')
        .select('amount, transaction_date')
        .eq('member_id', memberId)
        .eq('transaction_type', 'faith_promise')
        .is('deleted_at', null);

    if (error) {
        throw new Error(`Failed to fetch faith promise giving: ${error.message}`);
    }
    return data || [];
};

/**
 * Fetches faith promise ledger records.
 */
export const getFaithPromiseLedger = async (year: number, memberId?: string): Promise<FaithPromiseLedger[]> => {
    let query = supabase
        .from('faith_promise_ledger')
        .select('*')
        .eq('year', year)
        .order('surname');

    if (memberId && memberId !== 'all') {
        query = query.eq('member_id', memberId);
    }

    const { data, error } = await query;
    if (error) {
        throw new Error(`Failed to fetch ledger: ${error.message}`);
    }
    return data as FaithPromiseLedger[];
};

/**
 * Fetches faith promise transactions for specific year and members.
 */
export const getFaithPromiseTransactions = async (year: number, memberIds: string[]): Promise<any[]> => {
    if (memberIds.length === 0) return [];
    const { data, error } = await supabase
        .from('financial_records')
        .select('member_id, transaction_date, amount')
        .eq('transaction_type', 'faith_promise')
        .in('member_id', memberIds)
        .is('deleted_at', null)
        .gte('transaction_date', `${year}-01-01`)
        .lte('transaction_date', `${year}-12-31`);

    if (error) {
        throw new Error(`Failed to fetch faith promise transactions: ${error.message}`);
    }
    return data || [];
};

/**
 * Upserts a faith promise commitment.
 */
export const upsertFaithPromiseCommitment = async (payload: any): Promise<void> => {
    const { error } = await supabase
        .from("faith_promise_commitments")
        .upsert(payload, { onConflict: payload.id ? 'id' : 'member_id, year' });

    if (error) {
        throw new Error(`Failed to save faith promise commitment: ${error.message}`);
    }
};

/**
 * Deletes faith promise commitments.
 */
export const deleteFaithPromiseCommitments = async (ids: string[]): Promise<void> => {
    const { error } = await supabase
        .from("faith_promise_commitments")
        .delete()
        .in("id", ids);

    if (error) {
        throw new Error(`Failed to delete faith promise commitments: ${error.message}`);
    }
};

export type FinancialMutationAction =
    | 'INSERT'
    | 'BATCH_CREATE'
    | 'UPDATE'
    | 'DELETE'
    | 'RESTORE'
    | 'LOCK_PERIOD'
    | 'UNLOCK_PERIOD';

export const batchCreateFinancialRecords = async (
    records: Array<{ member_id: string | null; transaction_date: string; transaction_type: string; amount: number; pledge_purpose?: string; faith_promise_year?: number }>,
    duplicateOverride = false
): Promise<any> => {
    return submitFinancialMutation('BATCH_CREATE', {
        records,
        duplicate_override: duplicateOverride
    });
};

/**
 * Executes a financial mutation via the centralized financial-write endpoint.
 */
export const submitFinancialMutation = async (action: FinancialMutationAction, payload: Record<string, unknown>): Promise<any> => {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session || !session.access_token) {
        throw new Error('Not authenticated.');
    }

    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    if (!supabaseUrl) {
        throw new Error('Missing Supabase URL configuration.');
    }
    const endpoint = `${supabaseUrl}/functions/v1/financial-write`;

    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
            ...(supabaseAnonKey ? { apikey: supabaseAnonKey } : {})
        },
        body: JSON.stringify({ action, ...payload })
    });

    const rawBody = await response.text();
    let data: any = {};
    if (rawBody) {
        try {
            data = JSON.parse(rawBody);
        } catch {
            data = { error: rawBody };
        }
    }

    if (!response.ok) {
        throw new Error(data.error || 'An error occurred while saving financial records.');
    }

    return data;
};

