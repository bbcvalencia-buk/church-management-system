import type { FinancialRecord } from "@/types";

export type EditableFinancialRecord = Omit<Pick<
    FinancialRecord,
    "member_id" | "transaction_date" | "transaction_type" | "amount" | "pledge_purpose"
>, "member_id" | "pledge_purpose"> & { member_id: string | null; pledge_purpose: string | null };

export type FinancialRecordUpdate = EditableFinancialRecord & {
    payment_method: string | null;
    reference_number: string | null;
    envelope_number: string | null;
};

export const buildFinancialRecordUpdatePayload = (
    recordId: string,
    values: FinancialRecordUpdate
): { record_id: string } & FinancialRecordUpdate => {
    if (!recordId.trim()) throw new Error("A transaction ID is required to update a financial record.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.transaction_date)) throw new Error("A valid transaction date is required.");
    if (!Number.isFinite(values.amount) || values.amount <= 0) throw new Error("Amount must be greater than zero.");

    return { record_id: recordId, ...values };
};
