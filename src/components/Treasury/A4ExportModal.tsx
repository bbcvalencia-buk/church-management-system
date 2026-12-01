import React, { useRef, useState } from "react";
import { X, Download, FileText, Image as ImageIcon, Table } from "lucide-react";
import type { A4Dpi, A4Orientation } from "@/lib/a4ExportEngine";
import {
    A4_DIMENSIONS_PX,
    exportElementToA4Image,
    exportElementToA4Pdf,
    exportTransactionsToCsv
} from "@/lib/a4ExportEngine";
import { formatPHP } from "@/lib/treasuryCalculations";
import { getManilaIsoDate, sanitizeFilenamePart } from "@/lib/exportFilename";
import type { AggregatedTransaction } from "./types";
import { useToast } from "@/contexts/ToastContext";

interface A4ExportModalProps {
    isOpen: boolean;
    onClose: () => void;
    rows: AggregatedTransaction[];
    totals: {
        tithe: number;
        faith_promise: number;
        love_gift: number;
        pledge: number;
        total: number;
    };
    periodLabel: string;
    preparedBy?: string;
}

export const A4ExportModal: React.FC<A4ExportModalProps> = ({
    isOpen,
    onClose,
    rows,
    totals,
    periodLabel,
    preparedBy = "Church Treasurer"
}) => {
    const { showToast } = useToast();
    const printRef = useRef<HTMLDivElement>(null);
    const [orientation, setOrientation] = useState<A4Orientation>("portrait");
    const [dpi, setDpi] = useState<A4Dpi>(300);
    const [previewZoom, setPreviewZoom] = useState(0.75);
    const [exporting, setExporting] = useState(false);

    if (!isOpen) return null;

    const targetPx = A4_DIMENSIONS_PX[dpi][orientation];
    const baseFilename = `Church_Treasury_Report_${sanitizeFilenamePart(periodLabel)}_${getManilaIsoDate()}`;

    const handleImageExport = async (format: "png" | "jpeg") => {
        if (!printRef.current) return;
        setExporting(true);
        try {
            const dims = await exportElementToA4Image(printRef.current, {
                orientation,
                dpi,
                format,
                filename: baseFilename
            });
            showToast(`Exported ${format.toUpperCase()} (${dims.width}×${dims.height}px at ${dpi} DPI).`, "success");
        } catch {
            showToast(`Failed to export ${format.toUpperCase()}.`, "error");
        } finally {
            setExporting(false);
        }
    };

    const handlePdfExport = async () => {
        if (!printRef.current) return;
        setExporting(true);
        try {
            await exportElementToA4Pdf(printRef.current, {
                orientation,
                filename: baseFilename
            });
            showToast("Exported A4 PDF report.", "success");
        } catch {
            showToast("Failed to export PDF.", "error");
        } finally {
            setExporting(false);
        }
    };

    const handleCsvExport = () => {
        exportTransactionsToCsv(rows, baseFilename);
        showToast("Exported CSV.", "success");
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
                    <div>
                        <h2 className="text-lg font-semibold text-gray-900">A4 Print-Ready Report Export</h2>
                        <p className="text-xs text-gray-500">
                            ISO A4 ({orientation === "portrait" ? "210 × 297 mm" : "297 × 210 mm"}) — {targetPx.width} × {targetPx.height} px @ {dpi} DPI
                        </p>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
                        <X size={20} />
                    </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                        <div>
                            <label className="text-xs font-medium text-gray-600 mr-2">Orientation:</label>
                            <select
                                value={orientation}
                                onChange={(e) => setOrientation(e.target.value as A4Orientation)}
                                className="border border-gray-300 rounded px-2 py-1 text-sm bg-white"
                            >
                                <option value="portrait">A4 Portrait</option>
                                <option value="landscape">A4 Landscape</option>
                            </select>
                        </div>
                        <div className="flex items-center gap-1 rounded-md border border-gray-200 bg-white p-1">
                            {[['Fit', Math.min(1, (window.innerWidth - 64) / (orientation === 'portrait' ? 794 : 1123))], ['75%', 0.75], ['100%', 1], ['125%', 1.25]].map(([label, zoom]) => (
                                <button key={label} type="button" onClick={() => setPreviewZoom(Number(zoom))} className={`rounded px-2 py-1 text-xs ${previewZoom === Number(zoom) ? 'bg-slate-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{label}</button>
                            ))}
                        </div>
                        <div>
                            <label className="text-xs font-medium text-gray-600 mr-2">Resolution:</label>
                            <select
                                value={dpi}
                                onChange={(e) => setDpi(Number(e.target.value) as A4Dpi)}
                                className="border border-gray-300 rounded px-2 py-1 text-sm bg-white"
                            >
                                <option value={150}>150 DPI</option>
                                <option value={200}>200 DPI</option>
                                <option value={300}>300 DPI (Recommended)</option>
                            </select>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={exporting}
                            onClick={() => handleImageExport("png")}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
                        >
                            <ImageIcon size={15} /> Download PNG
                        </button>
                        <button
                            type="button"
                            disabled={exporting}
                            onClick={() => handleImageExport("jpeg")}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50"
                        >
                            <Download size={15} /> Download JPEG
                        </button>
                        <button
                            type="button"
                            disabled={exporting}
                            onClick={handlePdfExport}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:opacity-50"
                        >
                            <FileText size={15} /> Download PDF
                        </button>
                        <button
                            type="button"
                            onClick={handleCsvExport}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-white border border-gray-300 text-gray-700 rounded hover:bg-gray-100"
                        >
                            <Table size={15} /> Export CSV
                        </button>
                    </div>
                </div>

                <div className="flex-1 overflow-auto bg-gray-100 p-4">
                    <div
                        className="mx-auto w-fit origin-top"
                        style={{
                            transform: `scale(${previewZoom})`,
                            transformOrigin: 'top center'
                        }}
                    >
                    <div
                        ref={printRef}
                        className="bg-white p-8 text-gray-900 shadow-sm"
                        style={{ width: orientation === "portrait" ? "794px" : "1123px", minHeight: orientation === "portrait" ? "1123px" : "794px" }}
                    >
                        <div className="border-b-2 border-gray-800 pb-4 mb-6 flex justify-between items-end">
                            <div>
                                <p className="text-xs uppercase tracking-widest text-gray-500">Bible Baptist Church</p>
                                <h1 className="text-2xl font-bold text-gray-900">Treasury Financial Report</h1>
                                <p className="text-sm text-gray-600 mt-1">Reporting Period: {periodLabel}</p>
                            </div>
                            <div className="text-right text-xs text-gray-500">
                                <p>Generated: {new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date())}</p>
                                <p>Prepared By: {preparedBy}</p>
                            </div>
                        </div>

                        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
                            <div className="border border-gray-200 p-3 rounded">
                                <p className="text-[10px] uppercase text-gray-500">Total Tithes</p>
                                <p className="text-base font-bold">{formatPHP(totals.tithe)}</p>
                            </div>
                            <div className="border border-gray-200 p-3 rounded">
                                <p className="text-[10px] uppercase text-gray-500">Faith Promise</p>
                                <p className="text-base font-bold">{formatPHP(totals.faith_promise)}</p>
                            </div>
                            <div className="border border-gray-200 p-3 rounded">
                                <p className="text-[10px] uppercase text-gray-500">Love Gifts</p>
                                <p className="text-base font-bold">{formatPHP(totals.love_gift)}</p>
                            </div>
                            <div className="border border-gray-200 p-3 rounded">
                                <p className="text-[10px] uppercase text-gray-500">Pledges</p>
                                <p className="text-base font-bold">{formatPHP(totals.pledge)}</p>
                            </div>
                            <div className="border border-gray-200 p-3 rounded">
                                <p className="text-[10px] uppercase text-gray-500">Grand Total</p>
                                <p className="text-base font-bold text-blue-700">{formatPHP(totals.total)}</p>
                            </div>
                        </div>

                        <table className="w-full text-xs border-collapse">
                            <thead>
                                <tr className="border-b-2 border-gray-800 text-left">
                                    <th className="py-2 pr-2">Date</th>
                                    <th className="py-2 pr-2">Member</th>
                                    <th className="py-2 pr-2 text-right">Tithes</th>
                                    <th className="py-2 pr-2 text-right">Faith Promise</th>
                                    <th className="py-2 pr-2 text-right">Love Gift</th>
                                    <th className="py-2 pr-2 text-right">Pledge</th>
                                    <th className="py-2 text-right">Total</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200">
                                {rows.map((r) => (
                                    <tr key={r.key}>
                                        <td className="py-1.5 pr-2">{r.date}</td>
                                        <td className="py-1.5 pr-2">{r.member_name}</td>
                                        <td className="py-1.5 pr-2 text-right">{formatPHP(r.tithe)}</td>
                                        <td className="py-1.5 pr-2 text-right">{formatPHP(r.faith_promise)}</td>
                                        <td className="py-1.5 pr-2 text-right">{formatPHP(r.love_gift)}</td>
                                        <td className="py-1.5 pr-2 text-right">{formatPHP(r.pledge)}</td>
                                        <td className="py-1.5 text-right font-medium">{formatPHP(r.total)}</td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="border-t-2 border-gray-800 font-bold">
                                    <td colSpan={2} className="py-2">Grand Total ({rows.length} entries)</td>
                                    <td className="py-2 pr-2 text-right">{formatPHP(totals.tithe)}</td>
                                    <td className="py-2 pr-2 text-right">{formatPHP(totals.faith_promise)}</td>
                                    <td className="py-2 pr-2 text-right">{formatPHP(totals.love_gift)}</td>
                                    <td className="py-2 pr-2 text-right">{formatPHP(totals.pledge)}</td>
                                    <td className="py-2 text-right">{formatPHP(totals.total)}</td>
                                </tr>
                            </tfoot>
                        </table>

                        <div className="mt-8 pt-4 border-t border-gray-200 flex justify-between text-[10px] text-gray-400">
                            <span>Confidential — For Church Treasury &amp; Audit Use Only</span>
                            <span>Page 1</span>
                        </div>
                    </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
