import React from "react";
import { Link } from "react-router-dom";
import { Lock, Unlock, Printer, Upload, Plus, ClipboardCheck } from "lucide-react";

interface TreasuryActionHeaderProps {
    isChurchAdmin: boolean;
    canManageTreasury: boolean;
    activeTab: 'active' | 'deleted' | 'faith_promise';
    selectedMonth: string;
    isCurrentPeriodLocked: boolean;
    handleTogglePeriodLock: () => void;
    setShowImport: (show: boolean) => void;
    setShowPledgeForm: (show: boolean) => void;
    setShowBulkEntry?: (show: boolean) => void;
    setShowA4Export?: (show: boolean) => void;
    setShowVerification?: (show: boolean) => void;
}

export const TreasuryActionHeader: React.FC<TreasuryActionHeaderProps> = ({
    isChurchAdmin,
    canManageTreasury,
    activeTab,
    selectedMonth,
    isCurrentPeriodLocked,
    handleTogglePeriodLock,
    setShowImport,
    setShowPledgeForm,
    setShowBulkEntry,
    setShowA4Export,
    setShowVerification
}) => (
    <header className="flex flex-col gap-4 border-b border-[var(--color-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--color-primary)]">Finance</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--color-text-main)]">Treasury Dashboard</h1>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">Manage church contributions and financial records.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
            {canManageTreasury && activeTab === 'active' && setShowBulkEntry && (
                <button type="button" onClick={() => setShowBulkEntry(true)} className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                    <Plus size={16} /> Bulk Entry
                </button>
            )}
            {activeTab === 'faith_promise' ? (
                canManageTreasury && <button type="button" onClick={() => setShowPledgeForm(true)} className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800"><Plus size={16} /> New Commitment</button>
            ) : canManageTreasury && activeTab === 'active' ? (
                <Link to="/finance/new" className="inline-flex h-10 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-4 text-sm font-semibold text-[var(--color-text-main)] hover:bg-gray-50"><Plus size={16} /> New Entry</Link>
            ) : null}

            <div className="flex items-center gap-1">
                <Link to="/finance/reports" className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-[var(--color-text-muted)] hover:bg-gray-100 hover:text-[var(--color-text-main)]"><Printer size={16} /> Reports</Link>
                {activeTab === 'active' && setShowVerification && canManageTreasury && (
                    <button type="button" onClick={() => setShowVerification(true)} className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-[var(--color-text-muted)] hover:bg-gray-100 hover:text-[var(--color-text-main)]"><ClipboardCheck size={16} /> Verify</button>
                )}
                {activeTab === 'active' && setShowA4Export && (
                    <button type="button" onClick={() => setShowA4Export(true)} className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-[var(--color-text-muted)] hover:bg-gray-100 hover:text-[var(--color-text-main)]"><Printer size={16} /> A4 export</button>
                )}
                {isChurchAdmin && activeTab === 'active' && selectedMonth !== 'all' && (
                    <button type="button" onClick={handleTogglePeriodLock} aria-label={isCurrentPeriodLocked ? 'Unlock period' : 'Lock period'} title={isCurrentPeriodLocked ? 'Unlock period' : 'Lock period'} className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[var(--color-text-muted)] hover:bg-gray-100 hover:text-[var(--color-text-main)]">
                        {isCurrentPeriodLocked ? <Unlock size={16} /> : <Lock size={16} />}
                    </button>
                )}
            </div>

            {activeTab === 'faith_promise' && canManageTreasury && (
                <button type="button" onClick={() => setShowImport(true)} className="inline-flex h-10 items-center gap-2 rounded-md border border-[var(--color-border)] bg-white px-3 text-sm font-medium hover:bg-gray-50"><Upload size={16} /> Import</button>
            )}
        </div>
    </header>
);
