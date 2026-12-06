export interface AggregatedTransaction {
    key: string;
    member_id: string | null;
    date: string;
    member_name: string;
    member_status?: 'active' | 'inactive' | 'under_discipline' | null;
    tithe: number;
    faith_promise: number;
    love_gift: number;
    pledge: number;
    pledge_purpose?: string;
    total: number;
    is_deleted?: boolean;
}

export interface FinancialTransactionRow {
    id: string;
    member_id: string | null;
    date: string;
    member_name: string;
    member_status?: 'active' | 'inactive' | 'under_discipline' | null;
    transaction_type: 'tithe' | 'faith_promise' | 'love_gift' | 'pledge';
    amount: number;
    pledge_purpose: string;
    payment_method: string;
    reference_number: string;
    envelope_number: string;
    is_deleted: boolean;
}

export interface EditTransactionForm {
    member_id: string;
    date: string;
    transaction_type: FinancialTransactionRow['transaction_type'];
    amount: number | '';
    pledge_purpose: string;
    payment_method: string;
    reference_number: string;
    envelope_number: string;
}

export const EMPTY_EDIT_FORM: EditTransactionForm = {
    member_id: '',
    date: '',
    transaction_type: 'tithe',
    amount: '',
    pledge_purpose: '',
    payment_method: '',
    reference_number: '',
    envelope_number: ''
};
