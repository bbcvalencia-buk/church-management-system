import React, { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as memberService from "@/services/memberService";
import * as financeService from "@/services/financeService";
import { submitFinancialMutation } from "@/lib/financial";
import { getLatestSundayISODate, getPreviousSundayISODate } from "@/lib/date";
import type { FinancialRecord, Member } from "@/types";
import {
    DollarSign,
    Calendar,
    ArrowLeft,
    Save,
    Search,
    Info
} from "lucide-react";
import { useToast } from "@/contexts/ToastContext";
import { useSessionDraft, useSessionValue } from "@/hooks/useSessionDraft";

// Form state handles multiple contribution types at once
interface MultiEntryForm {
    transaction_date: string;
    tithe_amount: number | '';
    faith_promise_amount: number | '';
    love_gift_amount: number | '';
    pledge_amount: number | '';
    pledge_purpose: string;
}

const INITIAL_STATE: MultiEntryForm = {
    transaction_date: getLatestSundayISODate(),
    tithe_amount: '',
    faith_promise_amount: '',
    love_gift_amount: '',
    pledge_amount: '',
    pledge_purpose: ''
};

const normalizeIsoDate = (value: string | null | undefined) => {
    if (!value) return '';
    return value.length >= 10 ? value.slice(0, 10) : value;
};

const FinancialRecordForm: React.FC = () => {
    // Note: Edit mode for this multi-entry form is complex because records are stored individually.
    // For now, we will focus on CREATE mode. If editing, we might need a different approach 
    // or passing a specific transaction group ID if we had one.
    // Given the previous simple implementation, I'll support creating new "Batch" entries.

    const navigate = useNavigate();
    const { showToast } = useToast();
    const [form, setForm, clearFormDraft] = useSessionDraft<MultiEntryForm>('financial-record-form', INITIAL_STATE);
    const [saving, setSaving] = useState(false);
    const [checkingPeriod, setCheckingPeriod] = useState(false);
    const [periodLocked, setPeriodLocked] = useState(false);

    // Member Search State
    const [memberSearch, setMemberSearch] = useState("");
    const [members, setMembers] = useState<Member[]>([]);
    const [showMemberResults, setShowMemberResults] = useState(false);
    const [includeInactiveMembers, setIncludeInactiveMembers] = useState(false);
    const [selectedMember, setSelectedMember, clearMemberDraft] = useSessionValue<Member | null>('financial-record-member', null);
    const [memberRegistryCount, setMemberRegistryCount] = useState<number | null>(null);
    const [anonymousContribution, setAnonymousContribution] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState('');
    const [referenceNumber, setReferenceNumber] = useState('');
    const [envelopeNumber, setEnvelopeNumber] = useState('');

    useEffect(() => {
        const initializeTransactionDate = async () => {
            const latestSunday = getLatestSundayISODate();
            try {
                const latestRecordedDate = normalizeIsoDate(await financeService.getLatestFinancialTransactionDate('active'));
                if (latestRecordedDate === latestSunday) {
                    setForm((prev) => ({ ...prev, transaction_date: getPreviousSundayISODate() }));
                } else {
                    setForm((prev) => ({ ...prev, transaction_date: latestSunday }));
                }
            } catch (error) {
                console.error("Error initializing contribution date:", error);
                setForm((prev) => ({ ...prev, transaction_date: latestSunday }));
            }
        };

        initializeTransactionDate();
    }, []);

    useEffect(() => {
        const fetchMemberRegistryCount = async () => {
            try {
                const count = await memberService.getMemberCount();
                setMemberRegistryCount(count);
            } catch (error) {
                console.error("Error counting members:", error);
            }
        };

        fetchMemberRegistryCount();
    }, []);

    useEffect(() => {
        const checkPeriod = async () => {
            if (!form.transaction_date) return;
            setCheckingPeriod(true);
            try {
                const locks = await financeService.getFinancialPeriodLocks();
                const year = Number(form.transaction_date.slice(0, 4));
                const month = Number(form.transaction_date.slice(5, 7));
                setPeriodLocked((locks || []).some((lock: { year: number; month: number; unlocked_at: string | null }) => lock.year === year && lock.month === month && lock.unlocked_at === null));
            } catch (error) {
                console.error("Error checking financial period lock:", error);
                setPeriodLocked(false);
            } finally {
                setCheckingPeriod(false);
            }
        };

        checkPeriod();
    }, [form.transaction_date]);

    // Search Members
    useEffect(() => {
        const query = memberSearch.trim();
        if (selectedMember && query === `${selectedMember.first_name} ${selectedMember.surname}`.trim()) {
            return;
        }

        if (query.length > 0) {
            const timeoutId = setTimeout(async () => {
                try {
                    const data = await memberService.searchMembers(query, 20, includeInactiveMembers ? 'all' : 'active');
                    setMembers(data as Member[]);
                    setShowMemberResults(true);
                } catch (error) {
                    console.error("Error searching members:", error);
                    setMembers([]);
                    setShowMemberResults(true);
                }
            }, 300);
            return () => clearTimeout(timeoutId);
        } else {
            setMembers([]);
            setShowMemberResults(false);
        }
    }, [memberSearch, includeInactiveMembers]);

    const selectMember = (member: Member) => {
        setSelectedMember(member);
        setShowMemberResults(false);
        setMemberSearch(`${member.first_name} ${member.surname}`);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (checkingPeriod || periodLocked) {
            showToast(periodLocked ? "This financial period is locked." : "Checking the financial period. Please try again shortly.", 'error');
            return;
        }
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const addAnother = submitter?.value === 'add-another';
        if (!selectedMember && !anonymousContribution) {
            showToast("Please select a member.", 'error');
            return;
        }
        if (Number(form.pledge_amount) > 0 && !form.pledge_purpose.trim()) {
            showToast("Please enter a purpose for this pledge.", 'error');
            return;
        }

        const recordsToInsert: Array<{
            member_id: string | null;
            transaction_date: string;
            transaction_type: 'tithe' | 'faith_promise' | 'love_gift' | 'pledge';
            amount: number;
            payment_method: string | null;
            reference_number: string | null;
            envelope_number: string | null;
            faith_promise_year?: number;
            pledge_purpose?: string;
        }> = [];
        const baseRecord = {
            member_id: anonymousContribution ? null : selectedMember!.id,
            transaction_date: form.transaction_date,
            payment_method: paymentMethod.trim() || null,
            reference_number: referenceNumber.trim() || null,
            envelope_number: envelopeNumber.trim() || null
        };

        if (Number(form.tithe_amount) > 0) {
            recordsToInsert.push({
                ...baseRecord,
                transaction_type: 'tithe',
                amount: Number(form.tithe_amount)
            });
        }
        if (Number(form.faith_promise_amount) > 0) {
            recordsToInsert.push({
                ...baseRecord,
                transaction_type: 'faith_promise',
                amount: Number(form.faith_promise_amount),
                faith_promise_year: Number(form.transaction_date.slice(0, 4))
            });
        }
        if (Number(form.love_gift_amount) > 0) {
            recordsToInsert.push({
                ...baseRecord,
                transaction_type: 'love_gift',
                amount: Number(form.love_gift_amount)
            });
        }
        if (Number(form.pledge_amount) > 0) {
            recordsToInsert.push({
                ...baseRecord,
                transaction_type: 'pledge',
                amount: Number(form.pledge_amount),
                pledge_purpose: form.pledge_purpose.trim()
            });
        }

        if (recordsToInsert.length === 0) {
            showToast("Please enter at least one contribution amount.", 'error');
            return;
        }

        setSaving(true);
        try {
            const existing = await financeService.getFinancialRecordsForDuplicateCheck(anonymousContribution ? null : selectedMember!.id, form.transaction_date);
            const matchingIds = existing.filter((oldRecord) => recordsToInsert.some((record) =>
                record.transaction_type === oldRecord.transaction_type && Number(record.amount) === Number(oldRecord.amount) &&
                String(record.pledge_purpose || '') === String(oldRecord.pledge_purpose || '')
            )).map((record) => record.id as string);
            if (matchingIds.length > 0 && !window.confirm('A similar contribution already exists for this contributor and date. Continue and record this as a possible duplicate?')) {
                setSaving(false);
                return;
            }
            await submitFinancialMutation('INSERT', { records: recordsToInsert, duplicate_override: matchingIds.length > 0 });

            // Keep the same date for the next entry, but reset amounts
            setForm({
                ...INITIAL_STATE,
                transaction_date: form.transaction_date
            });
            clearMemberDraft();
            setMemberSearch("");
            setAnonymousContribution(false);
            setPaymentMethod('');
            setReferenceNumber('');
            setEnvelopeNumber('');
            showToast("Records saved successfully!", 'success');
            if (!addAnother) navigate('/finance');
        } catch (err: any) {
            showToast("Error saving records: " + err.message, 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="mx-auto max-w-3xl space-y-4 pb-10">
            <div className="flex items-center gap-4">
                <button
                    onClick={() => navigate(-1)}
                    className="p-2 hover:bg-white/10 rounded-none transition-colors"
                >
                    <ArrowLeft size={20} />
                </button>
                <div>
                    <h1 className="text-2xl font-bold">Record Contribution</h1>
                    <p className="text-sm text-[var(--color-text-muted)]">Log tithes, offerings, and pledges for a member.</p>
                </div>
            </div>

            <form onSubmit={handleSubmit} className="card-panel space-y-5 border border-[var(--color-border)] bg-white p-4 sm:p-6">

                {/* Header Section: Member & Date */}
                <div className="grid grid-cols-1 gap-4 border-b border-[var(--color-border)] pb-5 md:grid-cols-2">
                    <div className="space-y-2 relative">
                        <label htmlFor="contribution-member" className="text-sm font-semibold text-[var(--color-text-main)]">Contributor</label>
                        <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]"><input type="checkbox" checked={anonymousContribution} onChange={(event) => { setAnonymousContribution(event.target.checked); setSelectedMember(null); setMemberSearch(''); }} /> Record as anonymous contribution</label>
                        {!anonymousContribution && <>
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" size={18} />
                            <input
                                id="contribution-member"
                                type="text"
                                placeholder="Search name or member ID"
                                value={memberSearch}
                                onChange={(e) => {
                                    setMemberSearch(e.target.value);
                                    if (selectedMember && e.target.value !== `${selectedMember.first_name} ${selectedMember.surname}`) {
                                        setSelectedMember(null); // Clear selection if user types
                                    }
                                }}
                                className={`h-10 w-full rounded-md border bg-white pl-10 pr-3 text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50 transition-all
                                    ${selectedMember ? 'border-green-500/50' : 'border-[var(--color-border)]'}
                                `}
                            />
                            {showMemberResults && (
                                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-[var(--color-border)] rounded-none shadow-xl z-50 overflow-hidden max-h-72 overflow-y-auto">
                                    {members.length > 0 ? (
                                        members.map(m => (
                                            <button
                                                key={m.id}
                                                type="button"
                                                onClick={() => selectMember(m)}
                                                className="flex w-full items-center gap-3 border-b border-[var(--color-border)] p-2.5 text-left text-sm last:border-0 hover:bg-gray-50"
                                            >
                                                <div className="w-8 h-8 rounded-none bg-[var(--color-primary)]/10 text-[var(--color-primary)] flex items-center justify-center text-xs font-bold">
                                                    {(m.first_name?.[0] || 'U')}{(m.surname?.[0] || 'M')}
                                                </div>
                                                <div>
                                                    <p className="font-medium text-[var(--color-text-main)]">{m.first_name} {m.surname}</p>
                                                    <p className="text-xs text-[var(--color-text-muted)]">ID: {m.member_number || m.id_number} · <span className={m.membership_status === 'active' ? 'text-emerald-700' : 'text-amber-700'}>{m.membership_status.replace('_', ' ')}</span></p>
                                                </div>
                                            </button>
                                        ))
                                    ) : (
                                        <div className="p-3 text-sm text-[var(--color-text-muted)]">
                                            {memberRegistryCount === 0
                                                ? "No members in the registry yet. Add a member first, then try again."
                                                : `No members found for "${memberSearch.trim()}".`}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                            <input type="checkbox" checked={includeInactiveMembers} onChange={(event) => setIncludeInactiveMembers(event.target.checked)} className="rounded border-gray-300" />
                            Include inactive members
                        </label>
                        {selectedMember && selectedMember.membership_status !== 'active' && (
                            <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This member is {selectedMember.membership_status.replace('_', ' ')}. The contribution will be recorded without changing their membership status.</p>
                        )}
                        {memberRegistryCount === 0 && (
                            <p className="text-xs text-amber-700">
                                This is a new system with no member records yet. Add members in the Members Directory first.
                            </p>
                        )}
                        </>}
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="contribution-date" className="text-sm font-semibold text-[var(--color-text-main)]">Contribution date</label>
                        <div className="relative">
                            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" size={18} />
                            <input
                                id="contribution-date"
                                type="date"
                                required
                                value={form.transaction_date}
                                onChange={(e) => setForm({ ...form, transaction_date: e.target.value })}
                                className="h-10 w-full rounded-md border border-[var(--color-border)] bg-white pl-10 pr-3 text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50"
                            />
                        </div>
                        {periodLocked && <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This period is locked. Contributions cannot be added for this date.</p>}
                    </div>
                </div>

                {/* Amounts Section */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

                    {/* Tithe */}
                    <div className="space-y-2">
                        <label htmlFor="tithe-amount" className="text-sm font-semibold text-[var(--color-text-main)] flex items-center gap-2">
                            <Info size={14} /> Tithe Encl.
                        </label>
                        <div className="relative group">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] font-mono">₱</span>
                            <input
                                id="tithe-amount"
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={form.tithe_amount}
                                onChange={(e) => setForm({ ...form, tithe_amount: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                                className="h-10 w-full rounded-md border border-[var(--color-border)] bg-white pl-8 pr-3 font-mono text-sm text-[var(--color-text-main)] focus:border-[var(--color-primary)]/50 focus:ring-1 focus:ring-[var(--color-primary)]/50 transition-colors"
                            />
                        </div>
                    </div>

                    {/* Faith Promise */}
                    <div className="space-y-2">
                        <label htmlFor="faith-promise-amount" className="text-sm font-semibold text-[var(--color-text-main)] flex items-center gap-2">
                            <Info size={14} /> Faith Promise
                        </label>
                        <div className="relative group">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] font-mono">₱</span>
                            <input
                                id="faith-promise-amount"
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={form.faith_promise_amount}
                                onChange={(e) => setForm({ ...form, faith_promise_amount: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                                className="h-10 w-full rounded-md border border-[var(--color-border)] bg-white pl-8 pr-3 font-mono text-sm text-[var(--color-text-main)] focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50 transition-colors"
                            />
                        </div>
                    </div>

                    {/* Love Gift */}
                    <div className="space-y-2">
                        <label htmlFor="love-gift-amount" className="text-sm font-semibold text-[var(--color-text-main)] flex items-center gap-2">
                            <Info size={14} /> Love Gift
                        </label>
                        <div className="relative group">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] font-mono">₱</span>
                            <input
                                id="love-gift-amount"
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={form.love_gift_amount}
                                onChange={(e) => setForm({ ...form, love_gift_amount: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                                className="h-10 w-full rounded-md border border-[var(--color-border)] bg-white pl-8 pr-3 font-mono text-sm text-[var(--color-text-main)] focus:border-gray-500/50 focus:ring-1 focus:ring-gray-500/50 transition-colors"
                            />
                        </div>
                    </div>

                    {/* Specific Pledge */}
                    <div className="rounded-md border border-[var(--color-border)] bg-gray-50 p-4 md:col-span-2">
                        <p className="mb-3 text-sm font-semibold text-[var(--color-text-main)] flex items-center gap-2">
                            <TargetIcon /> Specific Pledge
                        </p>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <label htmlFor="pledge-amount" className="space-y-1 text-xs font-medium text-gray-600">
                                Amount
                                <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] font-mono">₱</span>
                                <input
                                    id="pledge-amount"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={form.pledge_amount}
                                    onChange={(e) => setForm({ ...form, pledge_amount: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                                    className="h-10 w-full rounded-md border border-[var(--color-border)] bg-white pl-8 pr-3 font-mono text-sm text-[var(--color-text-main)] focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50 transition-colors"
                                />
                                </div>
                            </label>
                            <label htmlFor="pledge-purpose" className="space-y-1 text-xs font-medium text-gray-600">
                                Purpose
                                <input
                                    id="pledge-purpose"
                                    type="text"
                                    value={form.pledge_purpose}
                                    onChange={(e) => setForm({ ...form, pledge_purpose: e.target.value })}
                                    placeholder="Enter pledge purpose"
                                    required={Number(form.pledge_amount) > 0}
                                    className="h-10 w-full rounded-md border border-[var(--color-border)] bg-white px-3 text-sm text-[var(--color-text-main)] focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50 transition-colors"
                                />
                            </label>
                        </div>
                    </div>

                </div>

                <div className="grid grid-cols-1 gap-3 rounded-md border border-[var(--color-border)] p-4 md:grid-cols-3">
                    <label className="space-y-1 text-xs font-medium text-gray-600">Payment method<input type="text" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} placeholder="Cash, bank, e-wallet…" className="h-10 w-full rounded-md border border-[var(--color-border)] px-3 text-sm" /></label>
                    <label className="space-y-1 text-xs font-medium text-gray-600">Reference number<input type="text" value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} className="h-10 w-full rounded-md border border-[var(--color-border)] px-3 text-sm" /></label>
                    <label className="space-y-1 text-xs font-medium text-gray-600">Envelope number<input type="text" value={envelopeNumber} onChange={(event) => setEnvelopeNumber(event.target.value)} className="h-10 w-full rounded-md border border-[var(--color-border)] px-3 text-sm" /></label>
                </div>

                <div className="flex flex-col-reverse justify-between gap-2 border-t border-[var(--color-border)] pt-4 sm:flex-row">
                    <div className="flex gap-2">
                        <button type="button" onClick={() => navigate('/finance')} className="h-10 rounded-md px-4 text-sm font-medium text-gray-600 hover:bg-gray-100">Cancel</button>
                    </div>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    <button
                        type="submit"
                        name="save-mode"
                        value="add-another"
                        disabled={saving}
                        className="h-10 rounded-md border border-[var(--color-border)] bg-white px-4 text-sm font-medium text-[var(--color-text-main)] transition-colors hover:bg-gray-50 disabled:opacity-50"
                    >
                        {saving ? 'Saving...' : 'Save and Add Another'}
                    </button>
                    <button type="submit" name="save-mode" value="finish" disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
                        <Save size={16} /> {saving ? 'Saving...' : 'Save Record'}
                    </button>
                    </div>
                </div>
            </form>
        </div>
    );
};

const TargetIcon = () => (
    <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="lucide lucide-target"
    >
        <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
    </svg>
);

export default FinancialRecordForm;
