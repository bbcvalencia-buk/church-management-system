import React, { useEffect, useMemo, useRef, useState } from "react";
import * as financeService from "@/services/financeService";
import * as memberService from "@/services/memberCrudService";
import type { FinancialRecord, Member } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { PinConfirmModal } from "@/components/PinConfirmModal";
import { Lock } from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import { useToast } from "@/contexts/ToastContext";
import FaithPromiseLedgerTab from "@/components/finance/FaithPromiseLedgerTab";
import FaithPromiseQuickAdd from "@/components/finance/FaithPromiseQuickAdd";
import FaithPromisePledgeForm from "@/components/finance/FaithPromisePledgeForm";
import { FaithPromiseImport } from "@/components/finance/FaithPromiseImport";


type FinancialRecordWithMember = Omit<FinancialRecord, 'member_id'> & {
    member_id: string | null;
    deleted_at?: string | null;
    members?: Pick<Member, 'first_name' | 'surname' | 'membership_status'> | null;
};

import { TreasuryActionHeader } from "@/components/Treasury/TreasuryActionHeader";
import { TreasurySummaryCards } from "@/components/Treasury/TreasurySummaryCards";
import { TransactionTable } from "@/components/Treasury/TransactionTable";
import { EditTransactionModal } from "@/components/Treasury/EditTransactionModal";
import { BulkEntryModal } from "@/components/Treasury/BulkEntryModal";
import { A4ExportModal } from "@/components/Treasury/A4ExportModal";
import { CollectionVerificationModal } from "@/components/Treasury/CollectionVerificationModal";
import type { AggregatedTransaction, EditTransactionForm, FinancialTransactionRow } from "@/components/Treasury/types";
import { EMPTY_EDIT_FORM } from "@/components/Treasury/types";

const normalizeIsoDate = (value: string | null | undefined): string => {
    if (!value) return '';
    return value.length >= 10 ? value.slice(0, 10) : value;
};

const TreasuryDashboard: React.FC = () => {
    const { user, roles } = useAuth();
    const { showToast } = useToast();
    const isChurchAdmin = roles.includes('church_administrator');
    const canManageTreasury = roles.includes('church_administrator') || roles.includes('treasurer');

    const [rawRecords, setRawRecords] = useState<FinancialRecordWithMember[]>([]);
    const [visibleTransactions, setVisibleTransactions] = useState<FinancialTransactionRow[]>([]);
    const [periodLocks, setPeriodLocks] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [updating, setUpdating] = useState(false);

    const [activeTab, setActiveTab] = useState<'active' | 'deleted' | 'faith_promise'>(() => {
        try {
            const saved = sessionStorage.getItem('treasury-dashboard-state');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.activeTab) return parsed.activeTab;
            }
        } catch (e) { console.error(e); }
        return 'active';
    });
    const [selectedYear, setSelectedYear] = useState<number>(() => {
        try {
            const saved = sessionStorage.getItem('treasury-dashboard-state');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.selectedYear) return Number(parsed.selectedYear);
            }
        } catch (e) { console.error(e); }
        return new Date().getFullYear();
    });
    const [selectedMonth, setSelectedMonth] = useState<string>(() => {
        try {
            const saved = sessionStorage.getItem('treasury-dashboard-state');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.selectedMonth) return parsed.selectedMonth;
            }
        } catch (e) { console.error(e); }
        return 'all';
    });
    const [selectedSunday, setSelectedSunday] = useState<string>(() => {
        try {
            const saved = sessionStorage.getItem('treasury-dashboard-state');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.selectedSunday) return parsed.selectedSunday;
            }
        } catch (e) { console.error(e); }
        return '';
    });
    const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>(() => {
        try {
            const saved = sessionStorage.getItem('treasury-dashboard-state');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.sortDirection) return parsed.sortDirection;
            }
        } catch (e) { console.error(e); }
        return 'desc';
    });
    const [rangeStart, setRangeStart] = useState('');
    const [rangeEnd, setRangeEnd] = useState('');

    const [confirmRevert, setConfirmRevert] = useState<{ isOpen: boolean; record_id: string | null; date: string | null; name: string }>({
        isOpen: false, record_id: null, date: null, name: ''
    });

    const [editingRow, setEditingRow] = useState<FinancialTransactionRow | null>(null);
    const [editMembers, setEditMembers] = useState<Member[]>([]);
    const [editForm, setEditForm] = useState<EditTransactionForm>(EMPTY_EDIT_FORM);
    const [editDuplicateOverride, setEditDuplicateOverride] = useState(false);

    // PIN confirm modals
    const [pinModalAction, setPinModalAction] = useState<{ isOpen: boolean, action: 'edit' | 'delete' | 'restore' | 'lock' | null, payload?: any }>({
        isOpen: false, action: null
    });

    const [quickAddMember, setQuickAddMember] = useState<{ id: string, name: string } | null>(null);
    const [showPledgeForm, setShowPledgeForm] = useState(false);
    const [showImport, setShowImport] = useState(false);
    const [showBulkEntry, setShowBulkEntry] = useState(false);
    const [showA4Export, setShowA4Export] = useState(false);
    const [showVerification, setShowVerification] = useState(false);
    const initializedFiltersRef = useRef(false);
    const dashboardRef = useRef<HTMLDivElement>(null);



    // Persist changes in sessionStorage
    useEffect(() => {
        try {
            sessionStorage.setItem('treasury-dashboard-state', JSON.stringify({
                activeTab,
                selectedYear,
                selectedMonth,
                selectedSunday,
                rangeStart,
                rangeEnd,
                sortDirection
            }));
        } catch (e) { console.error(e); }
    }, [activeTab, selectedYear, selectedMonth, selectedSunday, rangeStart, rangeEnd, sortDirection]);

    useEffect(() => {
        if (initializedFiltersRef.current) return;

        const initializeFiltersFromLatestRecord = async () => {
            try {
                // If we already have stored state, skip fetching latest date to avoid overwriting selected settings
                const saved = sessionStorage.getItem('treasury-dashboard-state');
                if (saved) {
                    const parsed = JSON.parse(saved);
                    if (parsed.selectedYear) {
                        initializedFiltersRef.current = true;
                        return;
                    }
                }

                const latestDate = await financeService.getLatestFinancialTransactionDate('active');
                if (!latestDate) return;

                const parsed = new Date(`${latestDate}T00:00:00`);
                if (!Number.isNaN(parsed.getTime())) {
                    setSelectedYear(parsed.getFullYear());
                }
            } catch (err) {
                console.error("Error initializing financial filters:", err);
            } finally {
                initializedFiltersRef.current = true;
            }
        };

        initializeFiltersFromLatestRecord();
    }, []);

    useEffect(() => {
        fetchRecords();
        fetchPeriodLocks();
    }, [selectedYear, activeTab, selectedMonth, rangeStart, rangeEnd]);

    const fetchPeriodLocks = async () => {
        const data = await financeService.getFinancialPeriodLocks();
        if (data) setPeriodLocks(data);
    };

    const fetchRecords = async () => {
        setLoading(true);
        try {
            const formatDate = (date: Date) => {
                const year = date.getFullYear();
                const month = String(date.getMonth() + 1).padStart(2, '0');
                const day = String(date.getDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
            };

            let start: string;
            let end: string;

            if (rangeStart && rangeEnd) {
                start = rangeStart;
                end = rangeEnd;
            } else if (selectedMonth === 'all') {
                start = `${selectedYear}-01-01`;
                end = `${selectedYear}-12-31`;
            } else {
                const monthIndex = parseInt(selectedMonth, 10);
                const monthStart = new Date(selectedYear, monthIndex, 1);
                const monthEnd = new Date(selectedYear, monthIndex + 1, 0);
                start = formatDate(monthStart);
                end = formatDate(monthEnd);
            }

            const data = start <= end
                ? await financeService.getFinancialRecords(start, end, activeTab)
                : [];
            setRawRecords(data || []);
        } catch (err) {
            console.error("Error fetching financial records:", err);
            const message = err instanceof Error ? err.message : 'Unknown database error.';
            showToast(`Failed to load financial records: ${message}`, 'error');
        } finally {
            setLoading(false);
        }
    };

    const aggregatedData = useMemo(() => {
        const map = new Map<string, AggregatedTransaction>();

        rawRecords.forEach(record => {
            const recordDate = normalizeIsoDate(record.transaction_date);
            if (!recordDate) return;

            if ((!rangeStart || !rangeEnd) && selectedMonth !== 'all' && recordDate.slice(5, 7) !== String(Number(selectedMonth) + 1).padStart(2, '0')) {
                return;
            }

            if (selectedSunday && recordDate !== selectedSunday) {
                return;
            }
            if (rangeStart && rangeEnd && (recordDate < rangeStart || recordDate > rangeEnd)) {
                return;
            }

            const key = `${record.member_id}_${recordDate}`;

            if (!map.has(key)) {
                map.set(key, {
                    key,
                    member_id: record.member_id,
                    date: recordDate,
                    member_name: record.member_id === null ? 'Anonymous contributor' : record.members ? `${record.members.first_name} ${record.members.surname}` : 'Unknown',
                    member_status: record.members?.membership_status ?? null,
                    tithe: 0,
                    faith_promise: 0,
                    love_gift: 0,
                    pledge: 0,
                    total: 0,
                    pledge_purpose: '',
                    is_deleted: !!(record as any).deleted_at
                });
            }

            const entry = map.get(key)!;
            const amount = Number(record.amount) || 0;

            if (record.transaction_type === 'tithe') entry.tithe += amount;
            else if (record.transaction_type === 'faith_promise') entry.faith_promise += amount;
            else if (record.transaction_type === 'love_gift') entry.love_gift += amount;
            else if (record.transaction_type === 'pledge') {
                entry.pledge += amount;
                entry.pledge_purpose = record.pledge_purpose || entry.pledge_purpose || '';
            }

            entry.total += amount;
        });

        const rows = Array.from(map.values());
        rows.sort((a, b) => {
            const dateDiff = a.date.localeCompare(b.date);
            if (dateDiff !== 0) return sortDirection === 'asc' ? dateDiff : -dateDiff;
            return a.member_name.localeCompare(b.member_name);
        });

        return rows;
    }, [rawRecords, selectedMonth, selectedSunday, sortDirection, rangeStart, rangeEnd]);

    const transactionRows = useMemo<FinancialTransactionRow[]>(() => rawRecords.flatMap((record) => {
        const date = normalizeIsoDate(record.transaction_date);
        if (!date || (selectedSunday && date !== selectedSunday)) return [];
        if (selectedMonth !== 'all' && !rangeStart && date.slice(5, 7) !== String(Number(selectedMonth) + 1).padStart(2, '0')) return [];
        if (rangeStart && rangeEnd && (date < rangeStart || date > rangeEnd)) return [];
        return [{
            id: record.id,
            member_id: record.member_id,
            date,
            member_name: record.member_id === null ? 'Anonymous contributor' : record.members ? `${record.members.first_name} ${record.members.surname}` : 'Unknown',
            member_status: record.members?.membership_status ?? null,
            transaction_type: record.transaction_type,
            amount: Number(record.amount) || 0,
            pledge_purpose: record.pledge_purpose || '',
            is_deleted: !!record.deleted_at
        }];
    }).sort((a, b) => {
        const dateDiff = a.date.localeCompare(b.date);
        if (dateDiff !== 0) return sortDirection === 'asc' ? dateDiff : -dateDiff;
        return a.member_name.localeCompare(b.member_name);
    }), [rawRecords, selectedMonth, selectedSunday, sortDirection, rangeStart, rangeEnd]);

    const visibleRecords = useMemo(() => {
        const map = new Map<string, AggregatedTransaction>();
        visibleTransactions.forEach((row) => {
            const key = `${row.member_id}_${row.date}`;
            const aggregate = map.get(key) || {
                key, member_id: row.member_id, date: row.date, member_name: row.member_name,
                member_status: row.member_status ?? null, tithe: 0, faith_promise: 0,
                love_gift: 0, pledge: 0, total: 0, pledge_purpose: '', is_deleted: row.is_deleted
            };
            aggregate[row.transaction_type] += row.amount;
            aggregate.total += row.amount;
            if (row.transaction_type === 'pledge' && row.pledge_purpose) aggregate.pledge_purpose = row.pledge_purpose;
            map.set(key, aggregate);
        });
        return [...map.values()];
    }, [visibleTransactions]);

    const totals = useMemo(() => {
        return visibleTransactions.reduce((acc, curr) => ({
            ...acc,
            [curr.transaction_type]: acc[curr.transaction_type] + curr.amount,
            total: acc.total + curr.amount
        }), { tithe: 0, faith_promise: 0, love_gift: 0, pledge: 0, total: 0 });
    }, [visibleTransactions]);

    const formatCurrency = (amount: number) => {
        return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(amount);
    };

    const isCurrentPeriodLocked = useMemo(() => {
        if (selectedMonth === 'all' || (rangeStart && rangeEnd)) return false;
        const monthNum = parseInt(selectedMonth) + 1;
        return periodLocks.some(p => p.year === selectedYear && p.month === monthNum && p.unlocked_at === null);
    }, [selectedYear, selectedMonth, periodLocks, rangeStart, rangeEnd]);

    const handleTogglePeriodLock = async () => {
        if (selectedMonth === 'all' || (rangeStart && rangeEnd)) {
            showToast("Please select a specific month to lock/unlock.", 'error');
            return;
        }
        setPinModalAction({ isOpen: true, action: 'lock' });
    };

    const executeLockUnlock = async () => {
        setLoading(true);
        try {
            if (isCurrentPeriodLocked) {
                // Unlock
                await financeService.unlockFinancialPeriod(selectedYear, parseInt(selectedMonth) + 1, user?.id || '');
                showToast(`Period ${selectedYear}-${parseInt(selectedMonth) + 1} unlocked successfully.`, 'success');
            } else {
                // Lock
                await financeService.lockFinancialPeriod(selectedYear, parseInt(selectedMonth) + 1, user?.id || '');
                showToast(`Period ${selectedYear}-${parseInt(selectedMonth) + 1} locked successfully.`, 'success');
            }
            fetchPeriodLocks();
        } catch (err: any) {
            showToast("Failed to toggle period lock: " + err.message, 'error');
        } finally {
            setLoading(false);
            setPinModalAction({ isOpen: false, action: null });
        }
    };

    const openEditModal = async (row: FinancialTransactionRow) => {
        setEditingRow(row);
        setEditForm({
            member_id: row.member_id || '',
            date: row.date,
            transaction_type: row.transaction_type,
            amount: row.amount,
            pledge_purpose: row.pledge_purpose || ''
        });
        try {
            setEditMembers(await memberService.getAllMembers());
        } catch (error) {
            console.error('Could not load members for transaction editing:', error);
            showToast('Could not load the member list. You can still edit this transaction.', 'error');
        }
    };

    const closeEditModal = () => {
        setEditingRow(null);
        setEditForm(EMPTY_EDIT_FORM);
        setEditDuplicateOverride(false);
    };

    const prepareUpdate = async () => {
        if (!editingRow) return;
        const memberId = editForm.member_id || null;
        let duplicateOverride = false;
        if (memberId) {
            try {
                const existing = await financeService.getFinancialRecordsForDuplicateCheck(memberId, editForm.date);
                const matches = existing.filter((record) => record.id !== editingRow.id);
                if (matches.length > 0) {
                    const details = matches.map((record) => `${record.transaction_type}: ${formatCurrency(Number(record.amount))} (ID ${String(record.id).slice(0, 8)})`).join('\n');
                    duplicateOverride = window.confirm(`This member already has contribution(s) recorded on ${editForm.date}:\n\n${details}\n\nContinue and record the duplicate warning override?`);
                    if (!duplicateOverride) return;
                }
            } catch (error) {
                const message = error instanceof Error ? error.message : 'Unknown database error.';
                showToast(`Could not check for duplicate contributions: ${message}`, 'error');
                return;
            }
        }
        setEditDuplicateOverride(duplicateOverride);
        setPinModalAction({ isOpen: true, action: 'edit' });
    };

    const executeUpdateTransaction = async () => {
        if (!editingRow) return;

        const amount = Number(editForm.amount);
        if (!Number.isFinite(amount) || amount <= 0 || !editForm.date || (editForm.transaction_type === 'pledge' && !editForm.pledge_purpose.trim())) {
            showToast('Enter a valid date and positive amount. Pledge transactions also need a purpose.', 'error');
            setPinModalAction({ isOpen: false, action: null });
            return;
        }

        setUpdating(true);
        setPinModalAction({ isOpen: false, action: null });

        try {
            await financeService.updateFinancialRecord(editingRow.id, {
                member_id: editForm.member_id || null,
                transaction_date: editForm.date,
                transaction_type: editForm.transaction_type,
                amount,
                pledge_purpose: editForm.transaction_type === 'pledge' ? editForm.pledge_purpose.trim() : null
            }, editDuplicateOverride);
            await fetchRecords();
            showToast('Transaction history updated.', 'success');
            closeEditModal();
        } catch (err: any) {
            showToast('Failed to update transaction: ' + (err?.message || 'Unknown error'), 'error');
        } finally {
            setUpdating(false);
        }
    };

    const prepareDelete = (row: FinancialTransactionRow) => {
        setConfirmRevert({
            isOpen: true,
            record_id: row.id,
            date: row.date,
            name: row.member_name
        });
    };

    const promptDeletePin = () => {
        setConfirmRevert(prev => ({ ...prev, isOpen: false }));
        setPinModalAction({ isOpen: true, action: 'delete' });
    };

    const executeDeleteTransaction = async () => {
        setPinModalAction({ isOpen: false, action: null });
        setUpdating(true); // Using updating state for delete
        try {
            await financeService.submitFinancialMutation('DELETE', {
                record_id: confirmRevert.record_id,
                records: [{ id: confirmRevert.record_id }]
            });
            showToast('Transaction deleted. It can be restored from deleted records.', 'success');
            fetchRecords();
            setConfirmRevert({ isOpen: false, record_id: null, date: null, name: '' }); // Reset confirmRevert
        } catch (err: any) {
            showToast(err.message, 'error');
        } finally {
            setUpdating(false);
        }
    };

    const handleRestoreTransaction = async (row: FinancialTransactionRow) => {
        setPinModalAction({ isOpen: true, action: 'restore', payload: row });
    };

    const executeRestore = async () => {
        const row = pinModalAction.payload;
        setPinModalAction({ isOpen: false, action: null });
        setUpdating(true); // Using updating state for restore
        try {
            await financeService.restoreFinancialRecord(row.id);
            showToast("Transaction restored successfully.", 'success');
            fetchRecords();
        } catch (err: any) {
            showToast("Restore failed: " + err.message, 'error');
        } finally {
            setUpdating(false);
        }
    };

    const handlePinSuccess = () => {
        if (pinModalAction.action === 'edit') executeUpdateTransaction();
        if (pinModalAction.action === 'delete') executeDeleteTransaction();
        if (pinModalAction.action === 'restore') executeRestore();
        if (pinModalAction.action === 'lock') executeLockUnlock();
    };

    return (
        <div className="space-y-5 py-4" ref={dashboardRef}>
            {isCurrentPeriodLocked && selectedMonth !== 'all' && (
                <div role="status" className="flex items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
                    <Lock className="shrink-0 text-amber-700" size={17} />
                        <div>
                            <p className="font-semibold text-amber-900">Period locked</p>
                            <p className="text-amber-800">Financial records for this month cannot be edited or deleted.</p>
                        </div>
                </div>
            )}

            <TreasuryActionHeader
                isChurchAdmin={isChurchAdmin}
                canManageTreasury={canManageTreasury}
                activeTab={activeTab}
                selectedMonth={rangeStart && rangeEnd ? 'all' : selectedMonth}
                isCurrentPeriodLocked={isCurrentPeriodLocked}
                handleTogglePeriodLock={handleTogglePeriodLock}
                setShowImport={setShowImport}
                setShowPledgeForm={setShowPledgeForm}
                setShowBulkEntry={setShowBulkEntry}
                setShowA4Export={setShowA4Export}
                setShowVerification={setShowVerification}
            />

            <CollectionVerificationModal
                isOpen={showVerification}
                onClose={() => setShowVerification(false)}
                rows={aggregatedData}
                defaultDate={selectedSunday || undefined}
                verifiedBy={user?.email || 'Church Treasurer'}
            />

            <BulkEntryModal
                isOpen={showBulkEntry}
                onClose={() => setShowBulkEntry(false)}
                onSuccess={fetchRecords}
                defaultDate={selectedSunday || undefined}
            />

            <A4ExportModal
                isOpen={showA4Export}
                onClose={() => setShowA4Export(false)}
                rows={visibleRecords}
                totals={totals}
                periodLabel={rangeStart && rangeEnd ? `${rangeStart}-${rangeEnd}` : `${selectedYear}${selectedMonth !== 'all' ? `-${String(Number(selectedMonth) + 1).padStart(2, '0')}` : ''}${selectedSunday ? ` (${selectedSunday})` : ''}`}
                preparedBy={user?.email || 'Church Treasurer'}
            />

            {activeTab !== 'deleted' && <TreasurySummaryCards
                totals={totals}
                formatCurrency={formatCurrency}
                periodLabel={rangeStart && rangeEnd ? `${rangeStart} to ${rangeEnd}` : selectedSunday || `${selectedMonth === 'all' ? 'Jan–Dec' : new Date(0, Number(selectedMonth)).toLocaleString('en', { month: 'long' })} ${selectedYear}`}
            />}

            <div className="flex flex-col gap-3 border-b border-[var(--color-border)] sm:flex-row sm:items-end sm:justify-between">
                <div aria-label="Treasury record sections" className="flex gap-5 overflow-x-auto">
                    <button
                        type="button" aria-current={activeTab === 'active' ? 'page' : undefined}
                        className={`whitespace-nowrap border-b-2 px-1 pb-3 text-sm transition-colors ${activeTab === 'active' ? 'border-blue-700 font-semibold text-blue-800' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
                        onClick={() => setActiveTab('active')}
                    >
                        Transaction History
                    </button>
                    {isChurchAdmin && (
                        <button
                            type="button" aria-current={activeTab === 'deleted' ? 'page' : undefined}
                            className={`flex items-center gap-2 whitespace-nowrap border-b-2 px-1 pb-3 text-sm transition-colors ${activeTab === 'deleted' ? 'border-red-700 font-semibold text-red-800' : 'border-transparent text-gray-500 hover:text-red-700'}`}
                            onClick={() => setActiveTab('deleted')}
                        >
                            Deleted Records
                        </button>
                    )}
                    <button
                        type="button" aria-current={activeTab === 'faith_promise' ? 'page' : undefined}
                        className={`flex items-center gap-2 whitespace-nowrap border-b-2 px-1 pb-3 text-sm transition-colors ${activeTab === 'faith_promise' ? 'border-blue-700 font-semibold text-blue-800' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
                        onClick={() => setActiveTab('faith_promise')}
                    >
                        Faith Promise Ledger
                    </button>
                </div>

                {activeTab !== 'faith_promise' && (
                    <div className="flex flex-wrap items-center gap-2 pb-2">
                        <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-2.5 text-xs text-gray-600">
                            <span>Year</span>
                            <select
                                value={selectedYear}
                                onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
                                aria-label="Fiscal year"
                                className="border-0 bg-transparent p-0 text-sm font-medium text-gray-900 focus:ring-0"
                            >
                                {Array.from({ length: new Date().getFullYear() - 2015 + 2 }, (_, index) => 2015 + index).map(y => <option key={y} value={y}>{y}</option>)}
                            </select>
                        </label>

                        <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-2.5 text-xs text-gray-600">
                            <span>Month</span>
                            <select
                                value={selectedMonth}
                                onChange={(e) => setSelectedMonth(e.target.value)}
                                aria-label="Month"
                                className="border-0 bg-transparent p-0 text-sm font-medium text-gray-900 focus:ring-0"
                            >
                                <option value="all">All Months</option>
                                {Array.from({ length: 12 }, (_, i) => (
                                    <option key={i} value={i.toString()}>{new Date(0, i).toLocaleString('default', { month: 'long' }).toUpperCase()}</option>
                                ))}
                            </select>
                        </label>

                        <div className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-2.5 text-xs text-gray-600">
                            <span>Sunday</span>
                                <input
                                    type="date"
                                    value={selectedSunday}
                                    onChange={(e) => {
                                        const value = e.target.value;
                                        setSelectedSunday(value);
                                        if (value) {
                                            setSelectedYear(parseInt(value.substring(0, 4), 10));
                                            setSelectedMonth(String(parseInt(value.substring(5, 7), 10) - 1));
                                            setRangeStart('');
                                            setRangeEnd('');
                                        }
                                    }}
                                    aria-label="Exact contribution date"
                                    className="border-0 bg-transparent p-0 text-sm text-gray-900 focus:ring-0"
                                />
                                {selectedSunday && (
                                    <button
                                        type="button"
                                        onClick={() => setSelectedSunday('')}
                                        className="text-xs text-blue-700 hover:underline"
                                    >
                                        Clear
                                    </button>
                                )}
                        </div>

                        <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-2.5 text-xs text-gray-600">
                            <span>From</span>
                            <input type="date" value={rangeStart} max={rangeEnd || undefined} onChange={(event) => { setRangeStart(event.target.value); setSelectedSunday(''); }} aria-label="Range start date" className="w-32 border-0 bg-transparent p-0 text-sm text-gray-900 focus:ring-0" />
                        </label>
                        <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-2.5 text-xs text-gray-600">
                            <span>To</span>
                            <input type="date" value={rangeEnd} min={rangeStart || undefined} onChange={(event) => { setRangeEnd(event.target.value); setSelectedSunday(''); }} aria-label="Range end date" className="w-32 border-0 bg-transparent p-0 text-sm text-gray-900 focus:ring-0" />
                        </label>
                        <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-2.5 text-xs text-gray-600">
                            <span>Sort</span>
                            <select
                                value={sortDirection}
                                onChange={(e) => setSortDirection(e.target.value as 'asc' | 'desc')}
                                aria-label="Sort direction"
                                className="border-0 bg-transparent p-0 text-sm font-medium text-gray-900 focus:ring-0"
                            >
                                <option value="desc">Latest First</option>
                                <option value="asc">Oldest First</option>
                            </select>
                        </label>
                    </div>
                )}
            </div>

            {activeTab === 'faith_promise' ? (
                <FaithPromiseLedgerTab
                    selectedYear={selectedYear}
                    setSelectedYear={setSelectedYear}
                    onQuickAdd={(memberId, memberName) => setQuickAddMember({ id: memberId, name: memberName })}
                />
            ) : (
                <TransactionTable
                    rows={transactionRows}
                    loading={loading}
                    activeTab={activeTab}
                    canManageTreasury={canManageTreasury}
                    onFilteredDataChange={setVisibleTransactions}
                    formatCurrency={formatCurrency}
                    openEditModal={openEditModal}
                    prepareDelete={prepareDelete}
                    handleRestoreTransaction={handleRestoreTransaction}
                />
            )}

            {quickAddMember && (
                <FaithPromiseQuickAdd
                    memberId={quickAddMember.id}
                    memberName={quickAddMember.name}
                    year={selectedYear}
                    onClose={() => setQuickAddMember(null)}
                    onSuccess={() => {
                        showToast('Payment added successfully', 'success');
                        setQuickAddMember(null);
                        // Force refresh of ledger tab by remounting or triggering context fetch,
                        // for now we trigger fetchRecords which happens to run but not the child directly.
                        // Actually, updating selectedYear forces child re-render, we can just reload window
                        // or better yet wait until next version. A simple location.reload() to save time or fetchRecords
                    }}
                />
            )}

            {showPledgeForm && (
                <FaithPromisePledgeForm
                    onClose={() => setShowPledgeForm(false)}
                    onSuccess={() => {
                        showToast('Pledge saved successfully', 'success');
                        setShowPledgeForm(false);
                        // Refresh will happen automatically if we decouple it or just manually trigger
                        fetchRecords();
                    }}
                />
            )}

            {showImport && (
                <FaithPromiseImport
                    isOpen={showImport}
                    onClose={() => setShowImport(false)}
                    onSuccess={() => {
                        setShowImport(false);
                        fetchRecords();
                    }}
                />
            )}

            <ConfirmModal
                isOpen={confirmRevert.isOpen}
                title="Revert Transaction"
                message={`Are you sure you want to delete this transaction for ${confirmRevert.name} on ${confirmRevert.date}? It can be restored later.`}
                confirmText="Proceed to Delete"
                isDanger={true}
                onConfirm={promptDeletePin}
                onCancel={() => setConfirmRevert({ ...confirmRevert, isOpen: false })}
            />

            <PinConfirmModal
                isOpen={pinModalAction.isOpen}
                onClose={() => setPinModalAction({ isOpen: false, action: null })}
                onSuccess={handlePinSuccess}
                actionLabel={pinModalAction.action === 'delete' ? 'Delete' : pinModalAction.action === 'restore' ? 'Restore' : pinModalAction.action === 'lock' ? 'Confirm Lock Action' : 'Save Changes'}
            />

            {editingRow && (
                <EditTransactionModal
                    editingRow={editingRow}
                    members={editMembers}
                    editForm={editForm}
                    setEditForm={setEditForm}
                    closeEditModal={closeEditModal}
                    prepareUpdate={prepareUpdate}
                    updating={updating}
                />
            )}
        </div>
    );
};

export default TreasuryDashboard;
