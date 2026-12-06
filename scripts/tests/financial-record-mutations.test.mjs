import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFinancialRecordUpdatePayload } from '../../src/lib/financialRecordMutations.ts';

test('an edit payload targets the existing transaction ID while allowing editable fields to change', () => {
    const payload = buildFinancialRecordUpdatePayload('record-123', {
        member_id: 'member-456',
        transaction_date: '2026-12-06',
        transaction_type: 'pledge',
        amount: 250.5,
        pledge_purpose: 'Building project',
        payment_method: 'Cash',
        reference_number: 'REF-1',
        envelope_number: 'ENV-1'
    });

    assert.deepEqual(payload, {
        record_id: 'record-123',
        member_id: 'member-456',
        transaction_date: '2026-12-06',
        transaction_type: 'pledge',
        amount: 250.5,
        pledge_purpose: 'Building project',
        payment_method: 'Cash',
        reference_number: 'REF-1',
        envelope_number: 'ENV-1'
    });
});

test('an edit payload rejects missing IDs and non-positive amounts', () => {
    assert.throws(() => buildFinancialRecordUpdatePayload('', {
        member_id: 'member-456', transaction_date: '2026-12-06', transaction_type: 'tithe', amount: 1,
        payment_method: null, reference_number: null, envelope_number: null
    }), /transaction ID/i);
    assert.throws(() => buildFinancialRecordUpdatePayload('record-123', {
        member_id: 'member-456', transaction_date: '2026-12-06', transaction_type: 'tithe', amount: 0,
        payment_method: null, reference_number: null, envelope_number: null
    }), /greater than zero/i);
});
