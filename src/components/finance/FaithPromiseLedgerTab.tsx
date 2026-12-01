import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import type { FaithPromiseLedger } from '@/types';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { Search, Filter, Download, Plus, CheckCircle, Clock, XCircle, Printer } from 'lucide-react';
import { toCentavos, fromCentavos, formatPHP } from '@/lib/treasuryCalculations';

interface Props {
    selectedYear: number;
    setSelectedYear: (year: number) => void;
    onQuickAdd: (memberId: string, memberName: string) => void;
}

const getLedgerStatus = (ledger: FaithPromiseLedger) => {
    const committed = toCentavos(ledger.committed_amount);
    const received = toCentavos(ledger.total_paid);
    if (committed > 0 && received > committed) return { key: 'exceeded', label: 'Exceeded Commitment', color: 'bg-blue-50 text-blue-800 border-blue-200', icon: <CheckCircle size={14} /> };
    if (committed > 0 && received >= committed) return { key: 'fully_received', label: 'Fully Received', color: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: <CheckCircle size={14} /> };
    if (received > 0) return { key: 'partially_received', label: 'Partially Received', color: 'bg-amber-50 text-amber-800 border-amber-200', icon: <Clock size={14} /> };
    return { key: 'not_yet_received', label: 'Not Yet Received', color: 'bg-gray-100 text-gray-700 border-gray-200', icon: <XCircle size={14} /> };
};

const FaithPromiseLedgerTab: React.FC<Props> = ({ selectedYear, setSelectedYear, onQuickAdd }) => {
    const { roles } = useAuth();
    const { showToast } = useToast();
    const [ledgers, setLedgers] = useState<FaithPromiseLedger[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('ALL');

    const isChurchAdmin = roles.includes('church_administrator');

    useEffect(() => {
        fetchLedger();
    }, [selectedYear]);

    const fetchLedger = async () => {
        setLoading(true);
        try {
            const { data, error } = await supabase
                .from('faith_promise_ledger')
                .select('*')
                .eq('year', selectedYear);

            if (error) throw error;
            setLedgers(data as FaithPromiseLedger[]);
        } catch (err: any) {
            console.error("Error fetching FP Ledger:", err);
            showToast('Failed to load Faith Promise ledger.', 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleRollover = async () => {
        if (!isChurchAdmin || new Date().getMonth() !== 0) {
            showToast("Year Rollover is only available to administrators in January.", "error");
            return;
        }

        if (!confirm(`Are you sure you want to finalize ${selectedYear} and rollover to ${selectedYear + 1}?`)) return;

        showToast("Rollover feature logic to be implemented...", "info");
    };

    // Filter and aggregate
    const filteredLedgers = useMemo(() => {
        return ledgers.filter(l => {
            const matchesSearch =
                l.first_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                l.surname.toLowerCase().includes(searchTerm.toLowerCase()) ||
                (l.member_number && l.member_number.includes(searchTerm));
            const matchesStatus = statusFilter === 'ALL' || getLedgerStatus(l).key === statusFilter;
            return matchesSearch && matchesStatus;
        }).sort((a, b) => a.surname.localeCompare(b.surname));
    }, [ledgers, searchTerm, statusFilter]);

    const stats = useMemo(() => {
        let pledgedCentavos = 0;
        let receivedCentavos = 0;
        let remainingCentavos = 0;
        let fulfilledCount = 0;
        let partialCount = 0;
        let notReceivedCount = 0;
        let exceededCount = 0;

        ledgers.forEach(l => {
            pledgedCentavos += toCentavos(l.committed_amount);
            receivedCentavos += toCentavos(l.total_paid);
            remainingCentavos += l.remaining_balance > 0 ? toCentavos(l.remaining_balance) : 0;
            const status = getLedgerStatus(l).key;
            if (status === 'fully_received') fulfilledCount++;
            if (status === 'partially_received') partialCount++;
            if (status === 'not_yet_received') notReceivedCount++;
            if (status === 'exceeded') exceededCount++;
        });

        const totalPledged = fromCentavos(pledgedCentavos);
        const totalReceived = fromCentavos(receivedCentavos);
        const totalRemaining = fromCentavos(remainingCentavos);
        const pct = pledgedCentavos > 0 ? (receivedCentavos / pledgedCentavos) * 100 : 0;

        return { totalPledged, totalReceived, totalRemaining, pct, pledgedCount: ledgers.length, fulfilledCount, partialCount, notReceivedCount, exceededCount };
    }, [ledgers]);

    const formatCurrency = (amount: number) => formatPHP(amount);

    const downloadCsv = () => {
        const headers = ["Member No", "First Name", "Last Name", "Commitment Amount", "Actual Received", "Remaining Commitment", "Weekly Guide", "Difference", "Received Percent", "Status"];
        const rows = filteredLedgers.map(l => [
            l.member_number || '',
            l.first_name,
            l.surname,
            l.committed_amount,
            l.total_paid,
            l.remaining_balance,
            l.weekly_target.toFixed(2),
            l.variance.toFixed(2),
            l.fulfillment_pct.toFixed(2) + '%',
            getLedgerStatus(l).label
        ]);

        const escapeCsv = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
        const csvContent = "\uFEFF" + [headers, ...rows].map(row => row.map(escapeCsv).join(",")).join("\r\n");

        const encodedUri = URL.createObjectURL(new Blob([csvContent], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `Faith_Promise_Ledger_${selectedYear}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(encodedUri);
    };

    return (
        <div className="space-y-4">
            <section aria-label="Faith Promise commitment summary" className="space-y-2">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="border border-[var(--color-border)] border-l-4 border-l-blue-700 bg-white px-4 py-3">
                    <p className="text-xs font-medium text-gray-500">Total Commitments</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{formatCurrency(stats.totalPledged)}</p>
                </div>
                <div className="border border-[var(--color-border)] border-l-4 border-l-emerald-700 bg-white px-4 py-3">
                    <p className="text-xs font-medium text-gray-500">Actual Contributions Received</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{formatCurrency(stats.totalReceived)}</p>
                </div>
                <div className="border border-[var(--color-border)] border-l-4 border-l-amber-600 bg-white px-4 py-3">
                    <p className="text-xs font-medium text-gray-500">Remaining Commitment</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{formatCurrency(stats.totalRemaining)}</p>
                </div>
                <div className="border border-[var(--color-border)] border-l-4 border-l-slate-600 bg-white px-4 py-3">
                    <p className="text-xs font-medium text-gray-500">Received Percentage</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{stats.pct.toFixed(1)}%</p>
                </div>
            </div>
            <p className="text-xs text-gray-600">{stats.pledgedCount} members with commitments · {stats.fulfilledCount} fully received · {stats.partialCount} partially received · {stats.notReceivedCount} not yet received · {stats.exceededCount} exceeded</p>
            </section>

            {/* Actions Bar */}
            <div className="flex flex-col md:flex-row justify-between gap-4 card-panel p-4 bg-white">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                        <input
                            type="text"
                            placeholder="Search name or ID..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            className="pl-9 pr-4 py-2 border border-gray-200 rounded-none text-sm w-64 focus:ring-2 focus:ring-[var(--color-primary)]/20 focus:border-[var(--color-primary)]"
                        />
                    </div>

                    <div className="flex items-center gap-2 border border-gray-200 rounded-none px-3 py-2">
                        <Filter size={16} className="text-gray-400" />
                        <select
                            value={statusFilter}
                            onChange={e => setStatusFilter(e.target.value)}
                            className="bg-transparent text-sm border-none focus:ring-0 cursor-pointer"
                        >
                            <option value="ALL">All Statuses</option>
                            <option value="not_yet_received">Not Yet Received</option>
                            <option value="partially_received">Partially Received</option>
                            <option value="fully_received">Fully Received</option>
                            <option value="exceeded">Exceeded Commitment</option>
                        </select>
                    </div>

                    <div className="flex items-center gap-2 border border-gray-200 rounded-none px-3 py-2 bg-gray-50">
                        <span className="text-xs font-bold text-gray-500 uppercase">Year</span>
                        <select
                            value={selectedYear}
                            onChange={e => setSelectedYear(parseInt(e.target.value))}
                            className="bg-transparent text-sm border-none focus:ring-0 font-bold cursor-pointer"
                        >
                            {Array.from({ length: new Date().getFullYear() - 2015 + 2 }, (_, index) => 2015 + index).map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {/* Batch Print, CSV, Rollover etc. */}
                    <button onClick={downloadCsv} className="px-4 py-2 bg-white border border-gray-200 rounded-none text-sm font-medium hover:bg-gray-50 flex items-center gap-2 transition-colors">
                        <Download size={16} /> CSV
                    </button>
                    <button
                        onClick={() => window.open(`/finance/faith-promise-print?year=${selectedYear}`, '_blank')}
                        className="px-4 py-2 bg-white border border-gray-200 rounded-none text-sm font-medium hover:bg-gray-50 flex items-center gap-2 transition-colors"
                    >
                        <Printer size={16} /> Print All
                    </button>
                    {isChurchAdmin && new Date().getMonth() === 0 && (
                        <button onClick={handleRollover} className="px-4 py-2 bg-[var(--color-primary)] text-white rounded-none text-sm font-bold hover:bg-[var(--color-primary-dark)] flex items-center gap-2 shadow-sm transition-colors">
                            Year Rollover
                        </button>
                    )}
                </div>
            </div>

            {/* Table */}
            <div className="card-panel overflow-hidden bg-white">
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-200 text-xs font-bold uppercase tracking-wider text-gray-500">
                                <th className="p-4">Member</th>
                                <th className="p-4 text-right">Commitment Amount</th>
                                <th className="p-4 text-right">Actual Received</th>
                                <th className="p-4 text-right">Remaining Commitment</th>
                                <th className="p-4 text-right">Weekly Guide / Received</th>
                                <th className="p-4 text-center">Status</th>
                                <th className="p-4 text-center">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {loading ? (
                                <tr><td colSpan={7} className="p-8 text-center text-sm text-gray-500">Loading ledger...</td></tr>
                            ) : filteredLedgers.length === 0 ? (
                                <tr><td colSpan={7} className="p-8 text-center text-sm text-gray-500">No faith promise pledges found.</td></tr>
                            ) : (
                                filteredLedgers.map(row => {
                                    const badge = getLedgerStatus(row);

                                    return (
                                        <tr key={row.id} className="text-sm hover:bg-gray-50 transition-colors group">
                                            <td className="p-4">
                                                <div className="font-bold text-gray-900">{row.first_name} {row.surname}</div>
                                                <div className="text-xs text-gray-500 tracking-wider">{row.member_number || 'NO-ID'}</div>
                                            </td>
                                            <td className="p-4 text-right font-mono font-medium">{formatCurrency(row.committed_amount)}</td>
                                            <td className="p-4 text-right font-mono font-medium text-[var(--color-primary)]">{formatCurrency(row.total_paid)}</td>
                                            <td className="p-4 text-right font-mono font-medium text-slate-500">{formatCurrency(Math.max(0, row.remaining_balance))}</td>
                                            <td className="p-4 text-right">
                                                <div className="font-mono text-xs">{formatCurrency(row.expected_paid_by_now)} / {formatCurrency(row.total_paid)}</div>
                                                <div className={`text-[10px] font-bold ${row.variance >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                                    {row.variance >= 0 ? '+' : ''}{formatCurrency(row.variance)}
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <div className="flex justify-center">
                                                    <span className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[10px] font-semibold border ${badge.color}`}>
                                                        {badge.icon} {badge.label}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <div className="flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    <button
                                                        onClick={() => onQuickAdd(row.member_id, `${row.first_name} ${row.surname}`)}
                                                        className="px-3 py-1.5 bg-gray-50 text-[var(--color-primary)] hover:bg-[var(--color-primary-light)] rounded text-xs font-bold flex items-center gap-1 transition-colors"
                                                        title="Quick Add Payment"
                                                    >
                                                        <Plus size={14} /> Add Payment
                                                    </button>
                                                    <button
                                                        onClick={() => window.open(`/finance/faith-promise-print?year=${selectedYear}&member_id=${row.member_id}`, '_blank')}
                                                        className="p-1.5 text-gray-500 hover:bg-gray-100 rounded transition-colors"
                                                        title="Print Statement"
                                                    >
                                                        <Printer size={16} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default FaithPromiseLedgerTab;
