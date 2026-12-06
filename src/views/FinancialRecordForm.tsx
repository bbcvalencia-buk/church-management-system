import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as memberService from "@/services/memberService";
import * as financeService from "@/services/financeService";
import { submitFinancialMutation } from "@/lib/financial";
import type { Member } from "@/types";
import { ArrowLeft, Calendar, Info, Save, Search } from "lucide-react";
import { useToast } from "@/contexts/ToastContext";
import { useSessionDraft, useSessionValue } from "@/hooks/useSessionDraft";

type ContributionCategory = 'tithe' | 'faith_promise' | 'love_gift' | 'pledge';

interface ContributionForm {
    transaction_date: string;
    transaction_type: ContributionCategory;
    amount: number | '';
    pledge_purpose: string;
    notes: string;
}

const localToday = () => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

const createInitialState = (): ContributionForm => ({
    transaction_date: localToday(),
    transaction_type: 'tithe',
    amount: '',
    pledge_purpose: '',
    notes: ''
});

const CATEGORY_OPTIONS: Array<{ value: ContributionCategory; label: string }> = [
    { value: 'tithe', label: 'Tithe' },
    { value: 'faith_promise', label: 'Faith Promise' },
    { value: 'love_gift', label: 'Love Gift' },
    { value: 'pledge', label: 'Pledge' }
];

const FinancialRecordForm: React.FC = () => {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const [form, setForm, clearFormDraft] = useSessionDraft<ContributionForm>('financial-record-form-v2', createInitialState());
    const [saving, setSaving] = useState(false);
    const [checkingPeriod, setCheckingPeriod] = useState(false);
    const [periodLocked, setPeriodLocked] = useState(false);
    const [memberSearch, setMemberSearch] = useState('');
    const [members, setMembers] = useState<Member[]>([]);
    const [showMemberResults, setShowMemberResults] = useState(false);
    const [includeInactiveMembers, setIncludeInactiveMembers] = useState(false);
    const [selectedMember, setSelectedMember, clearMemberDraft] = useSessionValue<Member | null>('financial-record-member', null);
    const [memberRegistryCount, setMemberRegistryCount] = useState<number | null>(null);
    const [anonymousContribution, setAnonymousContribution] = useState(false);

    useEffect(() => {
        let isCurrent = true;
        const fetchMemberRegistryCount = async () => {
            try {
                const count = await memberService.getMemberCount();
                if (isCurrent) setMemberRegistryCount(count);
            } catch (error) {
                console.error('Error counting members:', error);
            }
        };
        void fetchMemberRegistryCount();
        return () => { isCurrent = false; };
    }, []);

    useEffect(() => {
        let isCurrent = true;
        const checkPeriod = async () => {
            if (!form.transaction_date) return;
            setCheckingPeriod(true);
            try {
                const locks = await financeService.getFinancialPeriodLocks();
                const year = Number(form.transaction_date.slice(0, 4));
                const month = Number(form.transaction_date.slice(5, 7));
                if (isCurrent) setPeriodLocked((locks || []).some((lock: { year: number; month: number; unlocked_at: string | null }) => lock.year === year && lock.month === month && lock.unlocked_at === null));
            } catch (error) {
                console.error('Error checking financial period lock:', error);
                if (isCurrent) setPeriodLocked(false);
            } finally {
                if (isCurrent) setCheckingPeriod(false);
            }
        };
        void checkPeriod();
        return () => { isCurrent = false; };
    }, [form.transaction_date]);

    useEffect(() => {
        const query = memberSearch.trim();
        if (selectedMember && query === `${selectedMember.first_name} ${selectedMember.surname}`.trim()) return;
        if (!query) {
            setMembers([]);
            setShowMemberResults(false);
            return;
        }
        const timeoutId = setTimeout(async () => {
            try {
                const data = await memberService.searchMembers(query, 20, includeInactiveMembers ? 'all' : 'active');
                setMembers(data as Member[]);
                setShowMemberResults(true);
            } catch (error) {
                console.error('Error searching members:', error);
                setMembers([]);
                setShowMemberResults(true);
            }
        }, 250);
        return () => clearTimeout(timeoutId);
    }, [memberSearch, selectedMember, includeInactiveMembers]);

    const selectMember = (member: Member) => {
        setSelectedMember(member);
        setMemberSearch(`${member.first_name} ${member.surname}`);
        setShowMemberResults(false);
    };

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (saving) return;
        if (checkingPeriod || periodLocked) {
            showToast(periodLocked ? 'This financial period is locked.' : 'Checking the financial period. Please try again shortly.', 'error');
            return;
        }
        if (!anonymousContribution && !selectedMember) {
            showToast('Select a member or choose Anonymous / Unidentified Contributor.', 'error');
            return;
        }
        const amount = Number(form.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
            showToast('Enter an amount greater than ₱0.00.', 'error');
            return;
        }
        if (form.transaction_type === 'pledge' && !form.pledge_purpose.trim()) {
            showToast('Enter a purpose for this pledge.', 'error');
            return;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(form.transaction_date)) {
            showToast('Choose a valid contribution date.', 'error');
            return;
        }

        const memberId = anonymousContribution ? null : selectedMember!.id;
        const record = {
            member_id: memberId,
            transaction_date: form.transaction_date,
            transaction_type: form.transaction_type,
            amount,
            notes: form.notes.trim() || null,
            ...(form.transaction_type === 'faith_promise' ? { faith_promise_year: Number(form.transaction_date.slice(0, 4)) } : {}),
            ...(form.transaction_type === 'pledge' ? { pledge_purpose: form.pledge_purpose.trim() } : {})
        };

        setSaving(true);
        try {
            // Anonymous contributions have no member identity and do not use member-based duplicate checks.
            let duplicateOverride = false;
            if (memberId) {
                const existing = await financeService.getFinancialRecordsForDuplicateCheck(memberId, form.transaction_date);
                if (existing.length > 0) {
                    const existingDetails = existing.map((item) => {
                        const category = CATEGORY_OPTIONS.find((option) => option.value === item.transaction_type)?.label || item.transaction_type;
                        const purpose = item.transaction_type === 'pledge' && item.pledge_purpose ? ` — ${item.pledge_purpose}` : '';
                        return `• ${category}: ₱${Number(item.amount).toFixed(2)}${purpose} (ID ${String(item.id).slice(0, 8)})`;
                    }).join('\n');
                    duplicateOverride = window.confirm(`This member already has contribution(s) recorded on ${form.transaction_date}:\n\n${existingDetails}\n\nReview these entries. Continue and add another contribution?`);
                    if (!duplicateOverride) return;
                }
            }

            await submitFinancialMutation('INSERT', { records: [record], duplicate_override: duplicateOverride });
            clearFormDraft();
            clearMemberDraft();
            setMemberSearch('');
            setAnonymousContribution(false);
            showToast('Contribution saved successfully.', 'success');
            navigate('/finance');
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown database error.';
            showToast(`Could not save contribution: ${message}`, 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="mx-auto max-w-3xl space-y-4 pb-10">
            <div className="flex items-center gap-4">
                <button type="button" onClick={() => navigate(-1)} className="rounded-md p-2 text-[var(--color-text-main)] transition-colors hover:bg-white/10" aria-label="Go back"><ArrowLeft size={20} /></button>
                <div>
                    <h1 className="text-2xl font-bold text-[var(--color-text-main)]">Record Contribution</h1>
                    <p className="text-sm text-[var(--color-text-muted)]">Record one contribution for a member or as anonymous.</p>
                </div>
            </div>

            <form onSubmit={handleSubmit} className="card-panel space-y-5 border border-[var(--color-border)] bg-white p-4 sm:p-6">
                <div className="grid grid-cols-1 gap-5 border-b border-[var(--color-border)] pb-5 md:grid-cols-2">
                    <div className="relative space-y-2">
                        <label className="text-sm font-semibold text-[var(--color-text-main)]" htmlFor="contribution-member">Contributor <span className="text-red-600">*</span></label>
                        <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]"><input type="checkbox" checked={anonymousContribution} onChange={(event) => { setAnonymousContribution(event.target.checked); setSelectedMember(null); setMemberSearch(''); }} /> Anonymous / Unidentified Contributor</label>
                        {!anonymousContribution && <>
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" size={18} aria-hidden="true" />
                                <input id="contribution-member" type="search" autoComplete="off" placeholder="Search member name or ID" value={memberSearch} onChange={(event) => { setMemberSearch(event.target.value); if (selectedMember && event.target.value !== `${selectedMember.first_name} ${selectedMember.surname}`) setSelectedMember(null); }} className={`h-11 w-full rounded-md border bg-white pl-10 pr-3 text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50 ${selectedMember ? 'border-emerald-500' : 'border-[var(--color-border)]'}`} />
                                {showMemberResults && <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto border border-[var(--color-border)] bg-white shadow-xl" role="listbox" aria-label="Member search results">
                                    {members.length > 0 ? members.map((member) => <button key={member.id} type="button" role="option" aria-selected={selectedMember?.id === member.id} onClick={() => selectMember(member)} className="flex w-full items-center justify-between border-b border-[var(--color-border)] p-3 text-left text-sm last:border-0 hover:bg-gray-50">
                                        <span className="font-medium text-[var(--color-text-main)]">{member.first_name} {member.surname}</span><span className="text-xs text-[var(--color-text-muted)]">{member.member_number || member.id_number} · {member.membership_status.replace('_', ' ')}</span>
                                    </button>) : <p className="p-3 text-sm text-[var(--color-text-muted)]">{memberRegistryCount === 0 ? 'No members are registered yet.' : `No members found for “${memberSearch.trim()}”.`}</p>}
                                </div>}
                            </div>
                            <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text-muted)]"><input type="checkbox" checked={includeInactiveMembers} onChange={(event) => setIncludeInactiveMembers(event.target.checked)} /> Include inactive members</label>
                            {selectedMember && selectedMember.membership_status !== 'active' && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This member is {selectedMember.membership_status.replace('_', ' ')}.</p>}
                        </>}
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="contribution-date" className="text-sm font-semibold text-[var(--color-text-main)]">Contribution date <span className="text-red-600">*</span></label>
                        <div className="relative">
                            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" size={18} aria-hidden="true" />
                            <input id="contribution-date" type="date" required value={form.transaction_date} onChange={(event) => setForm({ ...form, transaction_date: event.target.value })} className="h-11 w-full rounded-md border border-[var(--color-border)] bg-white pl-10 pr-3 text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50" />
                        </div>
                        {periodLocked && <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This period is locked. Contributions cannot be added for this date.</p>}
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div className="space-y-2">
                        <label htmlFor="contribution-category" className="text-sm font-semibold text-[var(--color-text-main)]">Contribution category <span className="text-red-600">*</span></label>
                        <select id="contribution-category" required value={form.transaction_type} onChange={(event) => setForm({ ...form, transaction_type: event.target.value as ContributionCategory, pledge_purpose: event.target.value === 'pledge' ? form.pledge_purpose : '' })} className="h-11 w-full rounded-md border border-[var(--color-border)] bg-white px-3 text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50">
                            {CATEGORY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                    </div>
                    <div className="space-y-2">
                        <label htmlFor="contribution-amount" className="text-sm font-semibold text-[var(--color-text-main)]">Amount <span className="text-red-600">*</span></label>
                        <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[var(--color-text-muted)]">₱</span><input id="contribution-amount" type="number" min="0.01" step="0.01" inputMode="decimal" required placeholder="0.00" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value === '' ? '' : Number(event.target.value) })} className="h-11 w-full rounded-md border border-[var(--color-border)] bg-white pl-8 pr-3 font-mono text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50" /></div>
                        <p className="flex items-center gap-1 text-xs text-[var(--color-text-muted)]"><Info size={13} aria-hidden="true" /> Enter an amount greater than ₱0.00.</p>
                    </div>
                    {form.transaction_type === 'pledge' && <div className="space-y-2 md:col-span-2">
                        <label htmlFor="pledge-purpose" className="text-sm font-semibold text-[var(--color-text-main)]">Pledge purpose <span className="text-red-600">*</span></label>
                        <input id="pledge-purpose" type="text" required value={form.pledge_purpose} onChange={(event) => setForm({ ...form, pledge_purpose: event.target.value })} placeholder="Enter the purpose of this pledge" className="h-11 w-full rounded-md border border-[var(--color-border)] bg-white px-3 text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50" />
                    </div>}
                    <div className="space-y-2 md:col-span-2">
                        <label htmlFor="contribution-notes" className="text-sm font-semibold text-[var(--color-text-main)]">Remarks <span className="font-normal text-[var(--color-text-muted)]">(optional)</span></label>
                        <textarea id="contribution-notes" rows={3} maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Add relevant notes about this contribution" className="w-full resize-y rounded-md border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-[var(--color-text-main)] focus:ring-2 focus:ring-[var(--color-primary)]/50" />
                    </div>
                </div>

                <div className="flex flex-col-reverse justify-between gap-3 border-t border-[var(--color-border)] pt-4 sm:flex-row">
                    <button type="button" onClick={() => navigate('/finance')} className="h-11 rounded-md px-4 text-sm font-medium text-gray-600 hover:bg-gray-100">Cancel</button>
                    <button type="submit" disabled={saving || checkingPeriod || periodLocked} className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"><Save size={16} />{saving ? 'Saving…' : 'Save Contribution'}</button>
                </div>
            </form>
        </div>
    );
};

export default FinancialRecordForm;
