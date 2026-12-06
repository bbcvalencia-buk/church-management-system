import React from "react";
import { X, Save } from "lucide-react";
import type { EditTransactionForm, FinancialTransactionRow } from "./types";
import type { Member } from "@/types";

interface EditTransactionModalProps {
    editingRow: FinancialTransactionRow;
    members: Member[];
    editForm: EditTransactionForm;
    setEditForm: (form: EditTransactionForm) => void;
    closeEditModal: () => void;
    prepareUpdate: () => void;
    updating: boolean;
}

export const EditTransactionModal: React.FC<EditTransactionModalProps> = ({
    editingRow,
    members,
    editForm,
    setEditForm,
    closeEditModal,
    prepareUpdate,
    updating
}) => {
    return (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-2xl bg-white rounded-none border border-gray-200 shadow-2xl overflow-hidden">
                <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Edit Transaction History</h3>
                        <p className="text-xs text-gray-500 mt-1">Transaction ID: {editingRow.id}</p>
                    </div>
                    <button
                        type="button"
                        onClick={closeEditModal}
                        className="p-2 rounded-none hover:bg-gray-100 text-gray-500"
                    >
                        <X size={16} />
                    </button>
                </div>

                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                        <label className="text-xs font-bold text-[var(--color-text-main)] uppercase tracking-wide">Contributor</label>
                        <select value={editForm.member_id} onChange={(e) => setEditForm({ ...editForm, member_id: e.target.value })} className="w-full mt-1 border border-gray-200 rounded-md p-2.5">
                            <option value="">Anonymous contribution</option>
                            {members.map((member) => <option key={member.id} value={member.id}>{member.surname}, {member.first_name} · {member.member_number || member.id_number}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="text-xs font-bold text-[var(--color-text-main)] uppercase tracking-wide">Transaction date</label>
                        <input type="date" value={editForm.date} onChange={(e) => setEditForm({ ...editForm, date: e.target.value })} className="w-full mt-1 border border-gray-200 rounded-md p-2.5" />
                    </div>
                    <div>
                        <label className="text-xs font-bold text-[var(--color-text-main)] uppercase tracking-wide">Category</label>
                        <select value={editForm.transaction_type} onChange={(e) => setEditForm({ ...editForm, transaction_type: e.target.value as EditTransactionForm['transaction_type'] })} className="w-full mt-1 border border-gray-200 rounded-md p-2.5">
                            <option value="tithe">Tithe</option><option value="faith_promise">Faith Promise</option><option value="love_gift">Love Gift</option><option value="pledge">Pledge</option>
                        </select>
                    </div>
                    <div className="md:col-span-2">
                        <label className="text-xs font-bold text-[var(--color-text-main)] uppercase tracking-wide">Amount</label>
                        <input type="number" min="0.01" step="0.01" value={editForm.amount} onChange={(e) => setEditForm({ ...editForm, amount: e.target.value === '' ? '' : Number(e.target.value) })} className="w-full mt-1 border border-gray-200 rounded-md p-2.5" />
                    </div>
                    <label className="text-xs font-bold text-[var(--color-text-main)] uppercase tracking-wide">Payment method<input type="text" value={editForm.payment_method} onChange={(e) => setEditForm({ ...editForm, payment_method: e.target.value })} className="w-full mt-1 border border-gray-200 rounded-md p-2.5 text-sm font-normal normal-case" /></label>
                    <label className="text-xs font-bold text-[var(--color-text-main)] uppercase tracking-wide">Reference number<input type="text" value={editForm.reference_number} onChange={(e) => setEditForm({ ...editForm, reference_number: e.target.value })} className="w-full mt-1 border border-gray-200 rounded-md p-2.5 text-sm font-normal normal-case" /></label>
                    <label className="text-xs font-bold text-[var(--color-text-main)] uppercase tracking-wide">Envelope number<input type="text" value={editForm.envelope_number} onChange={(e) => setEditForm({ ...editForm, envelope_number: e.target.value })} className="w-full mt-1 border border-gray-200 rounded-md p-2.5 text-sm font-normal normal-case" /></label>
                    <div className="md:col-span-2">
                        <label className="text-xs font-bold text-yellow-700 uppercase tracking-wide">Pledge Purpose</label>
                        <input
                            type="text"
                            value={editForm.pledge_purpose}
                            onChange={(e) => setEditForm({ ...editForm, pledge_purpose: e.target.value })}
                            placeholder="Required for pledge"
                            required={editForm.transaction_type === 'pledge'}
                            disabled={editForm.transaction_type !== 'pledge'}
                            className="w-full mt-1 border border-gray-200 rounded-none p-2.5"
                        />
                    </div>
                </div>

                <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end gap-3">
                    <button
                        type="button"
                        onClick={closeEditModal}
                        className="px-4 py-2 rounded-none border border-gray-200 text-gray-600 hover:bg-gray-100"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={prepareUpdate}
                        disabled={updating}
                        className="px-4 py-2 rounded-none bg-[var(--color-surface)] text-[var(--color-text-main)] border border-[var(--color-border)] text-[var(--color-text-main)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50 flex items-center gap-2"
                    >
                        <Save size={14} />
                        {updating ? 'Saving...' : 'Save Changes'}
                    </button>
                </div>
            </div>
        </div>
    );
};
