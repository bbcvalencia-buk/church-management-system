import React, { useEffect, useMemo, useState } from "react";
import { X, Plus, Trash2, AlertTriangle, CheckCircle2, Save, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import * as financeService from "@/services/financeService";
import { calculateBulkTotals, formatPHP, toCentavos, fromCentavos } from "@/lib/treasuryCalculations";
import { getLatestSundayISODate } from "@/lib/date";
import { useToast } from "@/contexts/ToastContext";

interface MemberOption {
    id: string;
    id_number?: number;
    member_number?: string | null;
    first_name: string;
    surname: string;
    membership_status: 'active' | 'inactive' | 'under_discipline';
}

interface BulkRow {
    rowId: string;
    member_id: string;
    member_search: string;
    tithe: string;
    faith_promise: string;
    love_gift: string;
    pledge: string;
    pledge_purpose: string;
    remarks: string;
}

interface BulkEntryModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    defaultDate?: string;
}

const DRAFT_STORAGE_KEY = "treasury-bulk-entry-draft";

const createEmptyRow = (): BulkRow => ({
    rowId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    member_id: "",
    member_search: "",
    tithe: "",
    faith_promise: "",
    love_gift: "",
    pledge: "",
    pledge_purpose: "",
    remarks: ""
});

export const BulkEntryModal: React.FC<BulkEntryModalProps> = ({
    isOpen,
    onClose,
    onSuccess,
    defaultDate
}) => {
    const { showToast } = useToast();
    const [members, setMembers] = useState<MemberOption[]>([]);
    const [collectionDate, setCollectionDate] = useState<string>(
        defaultDate || getLatestSundayISODate()
    );
    const [sessionRef, setSessionRef] = useState<string>("");
    const [includeInactiveMembers, setIncludeInactiveMembers] = useState(false);
    const [rows, setRows] = useState<BulkRow[]>([createEmptyRow(), createEmptyRow(), createEmptyRow()]);
    const [showReview, setShowReview] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [hasDraft, setHasDraft] = useState(false);
    const [activeMemberSearchRowId, setActiveMemberSearchRowId] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        if (defaultDate) setCollectionDate(defaultDate);
        const loadMembers = async () => {
            let req = supabase
                .from("members")
                .select("id, id_number, member_number, first_name, surname, membership_status")
                .order("surname", { ascending: true });
            if (!includeInactiveMembers) req.eq('membership_status', 'active');
            const { data, error } = await req;
            if (!error && data) {
                setMembers(data);
            }
        };
        loadMembers();

        try {
            const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && Array.isArray(parsed.rows) && parsed.rows.length > 0) {
                    setHasDraft(true);
                }
            }
        } catch {
            // ignore storage errors
        }
    }, [isOpen, includeInactiveMembers, defaultDate]);

    const restoreDraft = () => {
        try {
            const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
            if (!saved) return;
            const parsed = JSON.parse(saved);
            if (parsed.collectionDate) setCollectionDate(parsed.collectionDate);
            if (parsed.sessionRef) setSessionRef(parsed.sessionRef);
            setIncludeInactiveMembers(Boolean(parsed.includeInactiveMembers));
            if (Array.isArray(parsed.rows) && parsed.rows.length > 0) {
                setRows(parsed.rows.map((row: Partial<BulkRow>) => ({ ...createEmptyRow(), ...row })));
            }
            setHasDraft(false);
            showToast("Draft restored.", "success");
        } catch {
            showToast("Failed to restore draft.", "error");
        }
    };

    const saveDraft = () => {
        try {
            localStorage.setItem(
                DRAFT_STORAGE_KEY,
                JSON.stringify({ collectionDate, sessionRef, includeInactiveMembers, rows, savedAt: new Date().toISOString() })
            );
            showToast("Draft saved locally.", "success");
        } catch {
            showToast("Failed to save draft.", "error");
        }
    };

    const clearDraft = () => {
        try {
            localStorage.removeItem(DRAFT_STORAGE_KEY);
            setHasDraft(false);
        } catch {
            // ignore
        }
    };

    const totals = useMemo(() => calculateBulkTotals(rows), [rows]);

    const duplicateMemberIds = useMemo(() => {
        const counts = new Map<string, number>();
        rows.forEach((r) => {
            if (r.member_id && r.member_id !== '__anonymous__') counts.set(r.member_id, (counts.get(r.member_id) || 0) + 1);
        });
        return new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([id]) => id));
    }, [rows]);

    const validRows = useMemo(
        () =>
            rows.filter(
                (r) => r.member_id && (toCentavos(r.tithe) > 0 || toCentavos(r.faith_promise) > 0 || toCentavos(r.love_gift) > 0 || toCentavos(r.pledge) > 0)
            ),
        [rows]
    );

    const updateRow = (rowId: string, field: keyof BulkRow, value: string) => {
        setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, [field]: value } : r)));
    };

    const updateContributorSearch = (rowId: string, value: string) => {
        setRows((prev) => prev.map((row) => row.rowId === rowId
            ? { ...row, member_search: value, member_id: '' }
            : row));
        setActiveMemberSearchRowId(rowId);
    };

    const selectContributor = (rowId: string, memberId: string, label: string) => {
        setRows((prev) => prev.map((row) => row.rowId === rowId
            ? { ...row, member_id: memberId, member_search: label }
            : row));
        setActiveMemberSearchRowId(null);
    };

    const memberLabel = (member: MemberOption) => `${member.surname}, ${member.first_name}${member.member_number ? ` · ${member.member_number}` : member.id_number ? ` · ${member.id_number}` : ''}`;

    const addRow = () => setRows((prev) => [...prev, createEmptyRow()]);

    const removeRow = (rowId: string) => {
        setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.rowId !== rowId) : [createEmptyRow()]));
    };

    const handleSubmitBatch = async () => {
        if (!collectionDate) {
            showToast("Please select a collection date.", "error");
            return;
        }
        if (validRows.length === 0) {
            showToast("Select a contributor and enter at least one contribution amount.", "error");
            return;
        }
        const records: Array<{
            member_id: string | null;
            transaction_date: string;
            transaction_type: string;
            amount: number;
            faith_promise_year?: number;
            pledge_purpose?: string;
            description?: string;
        }> = [];

        for (const r of validRows) {
            const tithe = fromCentavos(toCentavos(r.tithe));
            const fp = fromCentavos(toCentavos(r.faith_promise));
            const loveGift = fromCentavos(toCentavos(r.love_gift));
            const pledge = fromCentavos(toCentavos(r.pledge));
            if (pledge > 0 && !r.pledge_purpose.trim()) {
                showToast("Each pledge entry needs a purpose.", "error");
                return;
            }
            const memberId = r.member_id === '__anonymous__' ? null : r.member_id;
            if (tithe > 0) {
                records.push({
                    member_id: memberId,
                    transaction_date: collectionDate,
                    transaction_type: "tithe",
                    amount: tithe,
                    description: sessionRef.trim() || undefined
                });
            }
            if (fp > 0) {
                records.push({
                    member_id: memberId,
                    transaction_date: collectionDate,
                    transaction_type: "faith_promise",
                    amount: fp,
                    faith_promise_year: Number(collectionDate.slice(0, 4)),
                    description: sessionRef.trim() || undefined
                });
            }
            if (loveGift > 0) records.push({ member_id: memberId, transaction_date: collectionDate, transaction_type: 'love_gift', amount: loveGift, description: sessionRef.trim() || undefined });
            if (pledge > 0) records.push({ member_id: memberId, transaction_date: collectionDate, transaction_type: 'pledge', amount: pledge, pledge_purpose: r.pledge_purpose.trim(), description: sessionRef.trim() || undefined });
        }

        setSubmitting(true);
        try {
            const duplicateMatchIds = new Set<string>();
            const duplicateDescriptions: string[] = [];
            for (const rawMemberId of new Set(validRows.map((row) => row.member_id))) {
                const memberId = rawMemberId === '__anonymous__' ? null : rawMemberId;
                if (!memberId) continue;
                const existing = await financeService.getFinancialRecordsForDuplicateCheck(memberId, collectionDate);
                existing.forEach((oldRecord) => {
                    duplicateMatchIds.add(String(oldRecord.id));
                    duplicateDescriptions.push(`• ${oldRecord.transaction_type}: ₱${Number(oldRecord.amount).toFixed(2)} (ID ${String(oldRecord.id).slice(0, 8)})`);
                });
            }
            if (duplicateMatchIds.size > 0 && !window.confirm(`One or more selected members already have contributions recorded on ${collectionDate}:\n\n${duplicateDescriptions.join('\n')}\n\nContinue and record this duplicate warning override in the audit log?`)) return;
            await financeService.batchCreateFinancialRecords(records, duplicateMatchIds.size > 0);
            clearDraft();
            showToast(`Saved ${records.length} contribution entries atomically.`, "success");
            setShowReview(false);
            setRows([createEmptyRow(), createEmptyRow(), createEmptyRow()]);
            onSuccess();
            onClose();
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Batch submission failed.";
            showToast(msg, "error");
        } finally {
            setSubmitting(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
                    <div>
                        <h2 className="text-lg font-semibold text-gray-900">Bulk Sunday Collection Entry</h2>
                        <p className="text-xs text-gray-500">Record multiple Tithes and Faith Promise contributions atomically</p>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
                        <X size={20} />
                    </button>
                </div>

                {hasDraft && (
                    <div className="bg-blue-50 border-b border-blue-200 px-6 py-2.5 flex items-center justify-between text-sm">
                        <span className="text-blue-800">You have an unsaved bulk entry draft.</span>
                        <div className="flex gap-2">
                            <button onClick={restoreDraft} className="text-blue-700 font-medium underline">
                                Restore Draft
                            </button>
                            <button onClick={clearDraft} className="text-gray-500 hover:text-gray-700">
                                Dismiss
                            </button>
                        </div>
                    </div>
                )}

                <div className="flex-1 space-y-4 overflow-y-auto p-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Collection Date</label>
                            <input
                                type="date"
                                value={collectionDate}
                                onChange={(e) => setCollectionDate(e.target.value)}
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Session Reference (Optional)</label>
                            <input
                                type="text"
                                placeholder="e.g., Sunday AM Service"
                                value={sessionRef}
                                onChange={(e) => setSessionRef(e.target.value)}
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                            />
                        </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-gray-600">
                        <input type="checkbox" checked={includeInactiveMembers} onChange={(event) => setIncludeInactiveMembers(event.target.checked)} className="rounded border-gray-300" />
                        Include inactive members in the list
                    </label>

                    {duplicateMemberIds.size > 0 && (
                        <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 px-4 py-2 rounded-lg text-xs">
                            <AlertTriangle size={16} />
                                <span>This member appears in multiple rows. Entries are allowed; matching existing transactions will prompt before saving.</span>
                        </div>
                    )}

                    <div className="border border-gray-200 rounded-lg overflow-x-auto max-h-[42vh]">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-gray-50 text-xs uppercase text-gray-600 sticky top-0">
                                <tr>
                                    <th className="px-3 py-2.5">Contributor</th>
                                    <th className="px-3 py-2.5 w-32">Tithes</th>
                                    <th className="px-3 py-2.5 w-32">Faith Promise</th>
                                    <th className="px-3 py-2.5 w-32">Love Gift</th>
                                    <th className="px-3 py-2.5 w-32">Pledge</th>
                                    <th className="px-3 py-2.5 w-48">Pledge purpose</th>
                                    <th className="px-3 py-2.5 w-32 text-right">Row Total</th>
                                    <th className="px-3 py-2.5 w-16 text-center">Remove</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {rows.map((row) => {
                                    const rowTotal = fromCentavos(toCentavos(row.tithe) + toCentavos(row.faith_promise) + toCentavos(row.love_gift) + toCentavos(row.pledge));
                                    const isDup = row.member_id && duplicateMemberIds.has(row.member_id);
                                    const searchTerm = row.member_search.trim().toLocaleLowerCase();
                                    const suggestions = members.filter((member) => `${member.first_name} ${member.surname} ${member.member_number || ''} ${member.id_number || ''}`.toLocaleLowerCase().includes(searchTerm)).slice(0, 8);
                                    const selectedMember = members.find((member) => member.id === row.member_id);
                                    const contributorValue = row.member_search || (row.member_id === '__anonymous__' ? 'Anonymous / Unidentified Contributor' : selectedMember ? memberLabel(selectedMember) : '');
                                    return (
                                        <tr key={row.rowId} className={isDup ? "bg-amber-50/50" : ""}>
                                            <td className="relative px-3 py-2">
                                                <div className="relative min-w-44">
                                                    <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                                                    <input
                                                        type="search"
                                                        role="combobox"
                                                        aria-label={`Search contributor for row`}
                                                        aria-autocomplete="list"
                                                        aria-expanded={activeMemberSearchRowId === row.rowId}
                                                        aria-controls={`bulk-contributor-options-${row.rowId}`}
                                                        autoComplete="off"
                                                        placeholder="Search contributor"
                                                        value={contributorValue}
                                                        onFocus={() => setActiveMemberSearchRowId(row.rowId)}
                                                        onBlur={() => window.setTimeout(() => setActiveMemberSearchRowId((current) => current === row.rowId ? null : current), 120)}
                                                        onChange={(event) => updateContributorSearch(row.rowId, event.target.value)}
                                                        className="w-full rounded border border-gray-300 bg-white py-1.5 pl-8 pr-2 text-sm"
                                                    />
                                                    {activeMemberSearchRowId === row.rowId && <div id={`bulk-contributor-options-${row.rowId}`} role="listbox" className="absolute left-0 top-full z-40 mt-1 max-h-56 w-64 overflow-y-auto rounded border border-gray-200 bg-white py-1 shadow-lg">
                                                        <button type="button" role="option" aria-selected={row.member_id === '__anonymous__'} onMouseDown={(event) => event.preventDefault()} onClick={() => selectContributor(row.rowId, '__anonymous__', 'Anonymous / Unidentified Contributor')} className="block w-full border-b border-gray-100 px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-blue-50">Anonymous / Unidentified Contributor</button>
                                                        {suggestions.map((member) => <button key={member.id} type="button" role="option" aria-selected={row.member_id === member.id} onMouseDown={(event) => event.preventDefault()} onClick={() => selectContributor(row.rowId, member.id, memberLabel(member))} className="block w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-blue-50">
                                                            <span className="block font-medium">{member.first_name} {member.surname}</span>
                                                            <span className="block text-xs text-gray-500">{member.member_number || member.id_number || member.id}{member.membership_status !== 'active' ? ` · ${member.membership_status.replace('_', ' ')}` : ''}</span>
                                                        </button>)}
                                                        {suggestions.length === 0 && <p className="px-3 py-2 text-xs text-gray-500">No contributors match this search.</p>}
                                                    </div>}
                                                </div>
                                            </td>
                                            <td className="px-3 py-2">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    placeholder="0.00"
                                                    value={row.tithe}
                                                    onChange={(e) => updateRow(row.rowId, "tithe", e.target.value)}
                                                    className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right"
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    placeholder="0.00"
                                                    value={row.faith_promise}
                                                    onChange={(e) => updateRow(row.rowId, "faith_promise", e.target.value)}
                                                    className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right"
                                                />
                                            </td>
                                            <td className="px-3 py-2"><input type="number" min="0" step="0.01" placeholder="0.00" value={row.love_gift} onChange={(e) => updateRow(row.rowId, "love_gift", e.target.value)} className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right" /></td>
                                            <td className="px-3 py-2"><input type="number" min="0" step="0.01" placeholder="0.00" value={row.pledge} onChange={(e) => updateRow(row.rowId, "pledge", e.target.value)} className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right" /></td>
                                            <td className="px-3 py-2"><input type="text" placeholder="Required for pledge" value={row.pledge_purpose} onChange={(e) => updateRow(row.rowId, "pledge_purpose", e.target.value)} disabled={toCentavos(row.pledge) <= 0} className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm disabled:bg-gray-100" /></td>
                                            <td className="px-3 py-2 text-right font-medium text-gray-800">
                                                {formatPHP(rowTotal)}
                                            </td>
                                            <td className="px-3 py-2 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => removeRow(row.rowId)}
                                                    className="text-gray-400 hover:text-red-600"
                                                    aria-label="Remove row"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <button
                        type="button"
                        onClick={addRow}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700"
                    >
                        <Plus size={16} /> Add Member Row
                    </button>

                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4 bg-gray-50 p-4 rounded-lg border border-gray-200">
                        <div>
                            <p className="text-xs text-gray-500 uppercase">Total Tithes ({totals.titheCount})</p>
                            <p className="text-lg font-semibold text-gray-900">{formatPHP(totals.tithes)}</p>
                        </div>
                        <div>
                            <p className="text-xs text-gray-500 uppercase">Total Faith Promise ({totals.faithPromiseCount})</p>
                            <p className="text-lg font-semibold text-gray-900">{formatPHP(totals.faithPromise)}</p>
                        </div>
                        <div><p className="text-xs text-gray-500 uppercase">Total Love Gifts</p><p className="text-lg font-semibold text-gray-900">{formatPHP(totals.loveGift)}</p></div>
                        <div><p className="text-xs text-gray-500 uppercase">Total Pledges</p><p className="text-lg font-semibold text-gray-900">{formatPHP(totals.pledges)}</p></div>
                        <div>
                            <p className="text-xs text-gray-500 uppercase">Combined Collection Total</p>
                            <p className="text-lg font-bold text-blue-700">{formatPHP(totals.combined)}</p>
                        </div>
                    </div>

                    {showReview && (
                        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-2">
                            <div className="flex items-center gap-2 text-blue-900 font-semibold text-sm">
                                <CheckCircle2 size={18} />
                                <span>Confirm Batch Submission</span>
                            </div>
                            <p className="text-xs text-blue-800">
                                Date: <strong>{collectionDate}</strong> | Members: <strong>{validRows.length}</strong> |
                                Tithes: <strong>{formatPHP(totals.tithes)}</strong> | Faith Promise: <strong>{formatPHP(totals.faithPromise)}</strong> | Love Gifts: <strong>{formatPHP(totals.loveGift)}</strong> | Pledges: <strong>{formatPHP(totals.pledges)}</strong> |
                                Combined: <strong>{formatPHP(totals.combined)}</strong>
                            </p>
                        </div>
                    )}
                </div>

                <div className="flex items-center justify-between px-6 py-4 border-t border-gray-200 bg-gray-50">
                    <button
                        type="button"
                        onClick={saveDraft}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-100"
                    >
                        <Save size={15} /> Save Draft
                    </button>
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-sm text-gray-700 hover:text-gray-900"
                        >
                            Cancel
                        </button>
                        {!showReview ? (
                            <button
                                type="button"
                                onClick={() => setShowReview(true)}
                                disabled={validRows.length === 0}
                                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                            >
                                Review Batch ({validRows.length})
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={handleSubmitBatch}
                                disabled={submitting}
                                className="px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50"
                            >
                                {submitting ? "Submitting..." : "Confirm & Submit Batch"}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
