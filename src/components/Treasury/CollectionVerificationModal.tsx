import React, { useEffect, useMemo, useState } from "react";
import { X, CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";
import { toCentavos, fromCentavos, formatPHP } from "@/lib/treasuryCalculations";
import { getLatestSundayISODate } from "@/lib/date";
import type { AggregatedTransaction } from "./types";
import { useToast } from "@/contexts/ToastContext";

interface CollectionVerificationModalProps {
    isOpen: boolean;
    onClose: () => void;
    rows: AggregatedTransaction[];
    defaultDate?: string;
    verifiedBy?: string;
}

export const CollectionVerificationModal: React.FC<CollectionVerificationModalProps> = ({
    isOpen,
    onClose,
    rows,
    defaultDate,
    verifiedBy = "Treasurer"
}) => {
    const { showToast } = useToast();
    const [collectionDate, setCollectionDate] = useState<string>(
        defaultDate || getLatestSundayISODate()
    );
    const [countedTithes, setCountedTithes] = useState<string>("");
    const [countedFaithPromise, setCountedFaithPromise] = useState<string>("");
    const [reconciliationNote, setReconciliationNote] = useState<string>("");
    const [finalized, setFinalized] = useState<boolean>(false);

    useEffect(() => {
        if (isOpen && defaultDate) {
            setCollectionDate(defaultDate);
            setFinalized(false);
        }
    }, [isOpen, defaultDate]);

    const recordedTotals = useMemo(() => {
        const matching = rows.filter((r) => r.date === collectionDate);
        let titheC = 0;
        let fpC = 0;
        for (const r of matching) {
            titheC += toCentavos(r.tithe);
            fpC += toCentavos(r.faith_promise);
        }
        return {
            count: matching.length,
            tithes: fromCentavos(titheC),
            faithPromise: fromCentavos(fpC),
            combined: fromCentavos(titheC + fpC)
        };
    }, [rows, collectionDate]);

    const countedTotals = useMemo(() => {
        const tC = toCentavos(countedTithes);
        const fpC = toCentavos(countedFaithPromise);
        return {
            tithes: fromCentavos(tC),
            faithPromise: fromCentavos(fpC),
            combined: fromCentavos(tC + fpC)
        };
    }, [countedTithes, countedFaithPromise]);

    const discrepancy = useMemo(() => {
        const titheDiffC = toCentavos(countedTotals.tithes) - toCentavos(recordedTotals.tithes);
        const fpDiffC = toCentavos(countedTotals.faithPromise) - toCentavos(recordedTotals.faithPromise);
        const totalDiffC = titheDiffC + fpDiffC;
        return {
            tithes: fromCentavos(titheDiffC),
            faithPromise: fromCentavos(fpDiffC),
            combined: fromCentavos(totalDiffC),
            hasDiscrepancy: titheDiffC !== 0 || fpDiffC !== 0
        };
    }, [countedTotals, recordedTotals]);

    if (!isOpen) return null;

    const handleFinalize = () => {
        if (discrepancy.hasDiscrepancy && !reconciliationNote.trim()) {
            showToast("Please provide a reconciliation explanation for the discrepancy.", "error");
            return;
        }
        setFinalized(true);
        showToast(`Collection for ${collectionDate} verified by ${verifiedBy}.`, "success");
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl overflow-hidden">
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
                    <div className="flex items-center gap-2">
                        <ShieldCheck className="text-blue-600" size={20} />
                        <div>
                            <h2 className="text-lg font-semibold text-gray-900">Sunday Collection Verification</h2>
                            <p className="text-xs text-gray-500">Compare physical cash count against recorded member contributions</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
                        <X size={20} />
                    </button>
                </div>

                <div className="p-6 space-y-5">
                    <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Collection Date</label>
                        <input
                            type="date"
                            value={collectionDate}
                            onChange={(e) => {
                                setCollectionDate(e.target.value);
                                setFinalized(false);
                            }}
                            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                        />
                        <p className="text-xs text-gray-500 mt-1">
                            {recordedTotals.count} member contribution(s) recorded for this date.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Actual Cash Counted — Tithes (PHP)</label>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={countedTithes}
                                onChange={(e) => {
                                    setCountedTithes(e.target.value);
                                    setFinalized(false);
                                }}
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Actual Cash Counted — Faith Promise (PHP)</label>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={countedFaithPromise}
                                onChange={(e) => {
                                    setCountedFaithPromise(e.target.value);
                                    setFinalized(false);
                                }}
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right"
                            />
                        </div>
                    </div>

                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50 text-xs uppercase text-gray-600">
                                <tr>
                                    <th className="px-4 py-2 text-left">Category</th>
                                    <th className="px-4 py-2 text-right">Recorded</th>
                                    <th className="px-4 py-2 text-right">Counted</th>
                                    <th className="px-4 py-2 text-right">Discrepancy</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                <tr>
                                    <td className="px-4 py-2 font-medium">Tithes</td>
                                    <td className="px-4 py-2 text-right">{formatPHP(recordedTotals.tithes)}</td>
                                    <td className="px-4 py-2 text-right">{formatPHP(countedTotals.tithes)}</td>
                                    <td className={`px-4 py-2 text-right font-medium ${discrepancy.tithes !== 0 ? "text-amber-600" : "text-green-600"}`}>
                                        {formatPHP(discrepancy.tithes)}
                                    </td>
                                </tr>
                                <tr>
                                    <td className="px-4 py-2 font-medium">Faith Promise</td>
                                    <td className="px-4 py-2 text-right">{formatPHP(recordedTotals.faithPromise)}</td>
                                    <td className="px-4 py-2 text-right">{formatPHP(countedTotals.faithPromise)}</td>
                                    <td className={`px-4 py-2 text-right font-medium ${discrepancy.faithPromise !== 0 ? "text-amber-600" : "text-green-600"}`}>
                                        {formatPHP(discrepancy.faithPromise)}
                                    </td>
                                </tr>
                                <tr className="bg-gray-50 font-bold">
                                    <td className="px-4 py-2">Combined Total</td>
                                    <td className="px-4 py-2 text-right">{formatPHP(recordedTotals.combined)}</td>
                                    <td className="px-4 py-2 text-right">{formatPHP(countedTotals.combined)}</td>
                                    <td className={`px-4 py-2 text-right ${discrepancy.hasDiscrepancy ? "text-amber-700" : "text-green-700"}`}>
                                        {formatPHP(discrepancy.combined)}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    {discrepancy.hasDiscrepancy ? (
                        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                            <div className="flex items-center gap-2 text-amber-800 text-xs font-semibold">
                                <AlertTriangle size={16} />
                                <span>Discrepancy detected. Member records are not altered automatically.</span>
                            </div>
                            <textarea
                                rows={2}
                                placeholder="Enter reconciliation explanation (required to finalize)..."
                                value={reconciliationNote}
                                onChange={(e) => setReconciliationNote(e.target.value)}
                                className="w-full border border-amber-300 rounded px-3 py-2 text-sm bg-white"
                            />
                        </div>
                    ) : (
                        <div className="flex items-center gap-2 bg-green-50 border border-green-200 text-green-800 px-4 py-2.5 rounded-lg text-xs">
                            <CheckCircle2 size={16} />
                            <span>Counted cash matches recorded member contributions.</span>
                        </div>
                    )}

                    {finalized && (
                        <div className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-4 py-2">
                            Verification finalized for <strong>{collectionDate}</strong> by <strong>{verifiedBy}</strong>.
                        </div>
                    )}
                </div>

                <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200 bg-gray-50">
                    <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-700 hover:text-gray-900">
                        Close
                    </button>
                    <button
                        type="button"
                        onClick={handleFinalize}
                        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
                    >
                        Finalize Verification
                    </button>
                </div>
            </div>
        </div>
    );
};
