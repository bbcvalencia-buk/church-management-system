import React, { useEffect, useMemo, useState } from "react";
import { Edit, Trash2, RefreshCcw, Search, ChevronLeft, ChevronRight } from "lucide-react";
import type { AggregatedTransaction } from "./types";

interface TransactionTableProps {
    aggregatedData: AggregatedTransaction[];
    loading: boolean;
    activeTab: 'active' | 'deleted' | 'faith_promise';
    canManageTreasury: boolean;
    onFilteredDataChange?: (rows: AggregatedTransaction[]) => void;
    formatCurrency: (amount: number) => string;
    openEditModal: (row: AggregatedTransaction) => void;
    prepareDelete: (row: AggregatedTransaction) => void;
    handleRestoreTransaction: (row: AggregatedTransaction) => void;
}

type Category = 'all' | 'tithe' | 'faith_promise' | 'love_gift' | 'pledge';
const PAGE_SIZE = 25;
const amountByCategory: Record<Exclude<Category, 'all'>, keyof AggregatedTransaction> = {
    tithe: 'tithe', faith_promise: 'faith_promise', love_gift: 'love_gift', pledge: 'pledge'
};

export const TransactionTable: React.FC<TransactionTableProps> = ({
    aggregatedData, loading, activeTab, canManageTreasury, onFilteredDataChange, formatCurrency, openEditModal, prepareDelete, handleRestoreTransaction
}) => {
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<Category>('all');
    const [memberStatus, setMemberStatus] = useState<'all' | 'active' | 'inactive'>('all');
    const [page, setPage] = useState(1);

    const filteredRows = useMemo(() => {
        const normalizedQuery = query.trim().toLocaleLowerCase();
        return aggregatedData.filter((row) => {
            const matchesName = !normalizedQuery || row.member_name.toLocaleLowerCase().includes(normalizedQuery);
            const matchesCategory = category === 'all' || Number(row[amountByCategory[category]]) > 0;
            const matchesStatus = memberStatus === 'all' || (memberStatus === 'active'
                ? row.member_status === 'active'
                : row.member_status === 'inactive' || row.member_status === 'under_discipline');
            return matchesName && matchesCategory && matchesStatus;
        });
    }, [aggregatedData, category, memberStatus, query]);

    useEffect(() => setPage(1), [category, memberStatus, query, activeTab]);
    useEffect(() => onFilteredDataChange?.(filteredRows), [filteredRows, onFilteredDataChange]);
    const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
    const visibleRows = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const firstRecord = filteredRows.length ? (page - 1) * PAGE_SIZE + 1 : 0;
    const lastRecord = Math.min(page * PAGE_SIZE, filteredRows.length);

    return (
        <section className="overflow-hidden border border-[var(--color-border)] bg-white" aria-labelledby="treasury-ledger-title">
            <div className="flex flex-col gap-3 border-b border-[var(--color-border)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h2 id="treasury-ledger-title" className="text-base font-semibold text-[var(--color-text-main)]">{activeTab === 'deleted' ? 'Deleted records' : 'Transaction history'}</h2>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{filteredRows.length.toLocaleString()} records</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                    <label className="relative block">
                        <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <span className="sr-only">Search member</span>
                        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search member" className="h-9 w-full rounded-md border border-[var(--color-border)] bg-white pl-9 pr-3 text-sm sm:w-56" />
                    </label>
                    <label>
                        <span className="sr-only">Filter by contribution category</span>
                        <select value={category} onChange={(event) => setCategory(event.target.value as Category)} className="h-9 w-full rounded-md border border-[var(--color-border)] bg-white px-3 text-sm sm:w-48">
                            <option value="all">All categories</option>
                            <option value="tithe">Tithes</option>
                            <option value="faith_promise">Faith Promise</option>
                            <option value="love_gift">Love Gifts</option>
                            <option value="pledge">Pledges</option>
                        </select>
                    </label>
                    <label>
                        <span className="sr-only">Filter by member status</span>
                        <select value={memberStatus} onChange={(event) => setMemberStatus(event.target.value as typeof memberStatus)} aria-label="Member status" className="h-9 w-full rounded-md border border-[var(--color-border)] bg-white px-3 text-sm sm:w-40">
                            <option value="all">All members</option>
                            <option value="active">Active members</option>
                            <option value="inactive">Inactive members</option>
                        </select>
                    </label>
                </div>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                    <thead className="bg-gray-50 text-xs font-semibold text-[var(--color-text-muted)]">
                        <tr>
                            <th scope="col" className="px-4 py-3">Date</th>
                            <th scope="col" className="px-4 py-3">Member</th>
                            <th scope="col" className="px-4 py-3 text-right">Tithes</th>
                            <th scope="col" className="px-4 py-3 text-right">Faith Promise</th>
                            <th scope="col" className="px-4 py-3 text-right">Love Gift</th>
                            <th scope="col" className="px-4 py-3 text-right">Pledge</th>
                            <th scope="col" className="px-4 py-3 text-right">Total</th>
                            <th scope="col" className="px-4 py-3 text-right">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                        {loading ? Array.from({ length: 5 }, (_, index) => (
                            <tr key={index} aria-hidden="true"><td colSpan={8} className="px-4 py-4"><div className="h-4 animate-pulse rounded bg-gray-100" /></td></tr>
                        )) : visibleRows.length === 0 ? (
                            <tr><td colSpan={8} className="px-4 py-12 text-center text-sm text-[var(--color-text-muted)]">No {activeTab === 'deleted' ? 'deleted ' : ''}records match these filters.</td></tr>
                        ) : visibleRows.map((row) => (
                            <tr key={row.key} className="hover:bg-gray-50/70">
                                <td className="whitespace-nowrap px-4 py-3 text-[var(--color-text-muted)]">{row.date}</td>
                                <td className="max-w-56 truncate px-4 py-3 font-medium text-[var(--color-text-main)]">{row.member_name}{row.member_status && <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-medium ${row.member_status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>{row.member_status === 'under_discipline' ? 'Under discipline' : row.member_status === 'active' ? 'Active' : 'Inactive'}</span>}{activeTab === 'deleted' && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700">Deleted</span>}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(row.tithe)}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(row.faith_promise)}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(row.love_gift)}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(row.pledge)}</td>
                                <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatCurrency(row.total)}</td>
                                <td className="px-4 py-2 text-right">
                                    <div className="inline-flex items-center gap-1">
                                        {activeTab === 'active' && canManageTreasury && <>
                                            <button type="button" onClick={() => openEditModal(row)} aria-label={`Edit ${row.member_name} contribution from ${row.date}`} title="Edit record" className="rounded p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900"><Edit size={15} /></button>
                                            <button type="button" onClick={() => prepareDelete(row)} aria-label={`Delete ${row.member_name} contribution from ${row.date}`} title="Delete record" className="rounded p-2 text-gray-500 hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button>
                                        </>}
                                        {activeTab === 'deleted' && canManageTreasury && <button type="button" onClick={() => handleRestoreTransaction(row)} aria-label={`Restore ${row.member_name} contribution from ${row.date}`} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"><RefreshCcw size={13} /> Restore</button>}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <footer className="flex items-center justify-between border-t border-[var(--color-border)] px-4 py-3 text-xs text-[var(--color-text-muted)]">
                <span>{firstRecord}–{lastRecord} of {filteredRows.length}</span>
                <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || loading} aria-label="Previous page" className="rounded border border-[var(--color-border)] p-1.5 enabled:hover:bg-gray-50 disabled:opacity-40"><ChevronLeft size={16} /></button>
                    <span>Page {page} of {pageCount}</span>
                    <button type="button" onClick={() => setPage((current) => Math.min(pageCount, current + 1))} disabled={page >= pageCount || loading} aria-label="Next page" className="rounded border border-[var(--color-border)] p-1.5 enabled:hover:bg-gray-50 disabled:opacity-40"><ChevronRight size={16} /></button>
                </div>
            </footer>
        </section>
    );
};
