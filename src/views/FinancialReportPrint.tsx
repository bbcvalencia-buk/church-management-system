import React, { useEffect, useMemo, useState } from "react";
import * as memberService from "@/services/memberService";
import * as systemService from "@/services/systemService";
import * as financeService from "@/services/financeService";
import type { FinancialRecord, Member, SystemSettings } from "@/types";
import { useAuth } from "@/contexts/AuthContext";
import { Printer, ArrowLeft, Download, Loader2, FileDown, RefreshCw } from "lucide-react";
// @ts-ignore
import { jsPDF } from "jspdf";
import * as htmlToImage from "html-to-image";
import {
    buildAllMembersStatementFilename,
    buildIndividualStatementFilename,
    buildIndividualCsvFilename
} from "@/lib/exportFilename";
import { fromCentavos, toCentavos } from "@/lib/treasuryCalculations";

interface RecordWithMember extends FinancialRecord {
    members: Member | null;
}

interface ReportData {
    member: Member;
    records: FinancialRecord[];
}

type ChurchStatementSettings = Pick<SystemSettings, "church_name" | "church_address">;

interface FaithPromiseCommitmentRow {
    member_id: string;
    promised_amount: number;
    weeks_committed?: number | null;
}

interface SundayRow {
    date: string;
    day: number;
    tithe: number;
    fpGiven: number;
    loveGift: number;
    pledge: number;
}

interface MonthStatement {
    monthIndex: number;
    monthLabel: string;
    rows: SundayRow[];
    totals: {
        tithe: number;
        loveGift: number;
        pledge: number;
        fpGiven: number;
    };
}

interface MemberStatement {
    months: MonthStatement[];
    annualFpGoal: number;
    fpPerSunday52: number;
    fpGiven: number;
    fpBalance: number | null;
    yearTithe: number;
    yearLoveGift: number;
    yearPledge: number;
}

const monthNames = [
    "JANUARY",
    "FEBRUARY",
    "MARCH",
    "APRIL",
    "MAY",
    "JUNE",
    "JULY",
    "AUGUST",
    "SEPTEMBER",
    "OCTOBER",
    "NOVEMBER",
    "DECEMBER"
];

const toIsoDate = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
};

const getSundaysByMonth = (year: number): Date[][] => {
    return Array.from({ length: 12 }, (_, month) => {
        const sundays: Date[] = [];
        const cursor = new Date(year, month, 1);
        while (cursor.getMonth() === month) {
            if (cursor.getDay() === 0) {
                sundays.push(new Date(cursor));
            }
            cursor.setDate(cursor.getDate() + 1);
        }
        return sundays;
    });
};

const formatAmount = (value: number, showDashForZero = true) => {
    const safe = Number(value) || 0;
    if (showDashForZero && Math.abs(safe) < 0.005) return "-";
    return safe.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const FinancialReportPrint: React.FC = () => {
    const { user } = useAuth();
    const [year, setYear] = useState(2026);
    const [selectedMemberId, setSelectedMemberId] = useState<string>("all");
    const [memberSearch, setMemberSearch] = useState("");
    const [memberStatusFilter, setMemberStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
    const [includeLoveGifts, setIncludeLoveGifts] = useState(true);
    const [includePledges, setIncludePledges] = useState(true);

    const [members, setMembers] = useState<Member[]>([]);
    const [reportData, setReportData] = useState<ReportData[]>([]);
    const [annualCommitmentByMember, setAnnualCommitmentByMember] = useState<Record<string, number>>({});
    const [commitmentWeeksByMember, setCommitmentWeeksByMember] = useState<Record<string, number>>({});
    const [creditedPaymentsByMember, setCreditedPaymentsByMember] = useState<Record<string, number>>({});
    const [churchSettings, setChurchSettings] = useState<ChurchStatementSettings>({
        church_name: "Bible Baptist Church",
        church_address: ""
    });
    const [loading, setLoading] = useState(false);
    const [generatingPdf, setGeneratingPdf] = useState(false);
    const [generatingPng, setGeneratingPng] = useState(false);
    const [previewZoom, setPreviewZoom] = useState<number>(1);
    const reportRef = React.useRef<HTMLDivElement>(null);
    const visibleMembers = useMemo(() => {
        const needle = memberSearch.trim().toLocaleLowerCase();
        if (!needle) return members;
        return members.filter((member) => `${member.member_number || ""} ${member.first_name} ${member.surname} ${member.id}`.toLocaleLowerCase().includes(needle));
    }, [members, memberSearch]);

    const yearOptions = useMemo(() => {
        const currentYear = new Date().getFullYear();
        return Array.from({ length: 6 }, (_, i) => currentYear - 3 + i).sort((a, b) => b - a);
    }, []);

    useEffect(() => {
        fetchMembers();
        fetchSystemSettings();
    }, []);

    useEffect(() => {
        generateReport();
    }, [year, selectedMemberId, memberStatusFilter, members]);

    const fetchMembers = async () => {
        try {
            const data = await memberService.getAllMembers();
            setMembers(data as Member[]);
        } catch (err) {
            console.error("Error fetching members:", err);
        }
    };

    const fetchSystemSettings = async () => {
        try {
            const data = await systemService.getSettings();
            if (data) {
                setChurchSettings({
                    church_name: data.church_name || "Bible Baptist Church",
                    church_address: data.church_address || ""
                });
            }
        } catch (err) {
            console.error("Failed to fetch system settings for statement header:", err);
        }
    };

    const generateReport = async () => {
        setLoading(true);

        try {
            const records = await financeService.getFinancialRecordsByYear(year, selectedMemberId);

            const grouped = new Map<string, ReportData>();

            if (selectedMemberId !== "all") {
                const selectedMember = members.find((m) => m.id === selectedMemberId);
                if (selectedMember) {
                    grouped.set(selectedMember.id, { member: selectedMember, records: [] });
                }
            }

            records.forEach((record: RecordWithMember) => {
                const memberData = record.members || members.find((m) => m.id === record.member_id);
                if (!memberData) return;

                if (!grouped.has(record.member_id)) {
                    grouped.set(record.member_id, { member: memberData, records: [] });
                }
                grouped.get(record.member_id)!.records.push(record);
            });

            let sortedData = Array.from(grouped.values()).sort((a, b) => {
                const surnameCompare = a.member.surname.localeCompare(b.member.surname);
                if (surnameCompare !== 0) return surnameCompare;
                return a.member.first_name.localeCompare(b.member.first_name);
            });

            if (memberStatusFilter !== 'all') {
                sortedData = sortedData.filter(({ member }) => memberStatusFilter === 'active'
                    ? member.membership_status === 'active'
                    : member.membership_status !== 'active');
            }

            const memberIds = sortedData.map((entry) => entry.member.id);
            if (memberIds.length === 0) {
                setReportData([]);
                setAnnualCommitmentByMember({});
                setCommitmentWeeksByMember({});
                setCreditedPaymentsByMember({});
                return;
            }

            const [commitmentRows, creditedPayments] = await Promise.all([
                financeService.getFaithPromiseCommitmentsByYear(year, memberIds),
                financeService.getFaithPromisePaymentsByCommitmentYear(year, memberIds)
            ]);

            const commitmentMap: Record<string, number> = {};
            const weeksMap: Record<string, number> = {};
            ((commitmentRows || []) as FaithPromiseCommitmentRow[]).forEach((row) => {
                commitmentMap[row.member_id] = Number(row.promised_amount) || 0;
                weeksMap[row.member_id] = Number(row.weeks_committed) || 0;
            });
            const creditedMap: Record<string, number> = {};
            (creditedPayments || []).forEach((payment: FinancialRecord) => {
                creditedMap[payment.member_id] = (creditedMap[payment.member_id] || 0) + toCentavos(payment.amount);
            });
            sortedData.forEach(({ member, records: memberRecords }) => {
                memberRecords.forEach((record) => {
                    if (record.transaction_type === "faith_promise" && record.faith_promise_year == null) {
                        creditedMap[member.id] = (creditedMap[member.id] || 0) + toCentavos(record.amount);
                    }
                });
            });
            setReportData(sortedData);
            setAnnualCommitmentByMember(commitmentMap);
            setCommitmentWeeksByMember(weeksMap);
            setCreditedPaymentsByMember(creditedMap);
        } catch (err) {
            console.error("Error generating report:", err);
            setReportData([]);
            setAnnualCommitmentByMember({});
            setCommitmentWeeksByMember({});
            setCreditedPaymentsByMember({});
        } finally {
            setLoading(false);
        }
    };

    const statementsByMember = useMemo(() => {
        const sundayMonths = getSundaysByMonth(year);
        const result: Record<string, MemberStatement> = {};

        reportData.forEach((entry) => {
            const byDate = new Map<string, { tithe: number; fpGiven: number; loveGift: number; pledge: number }>();

            entry.records.forEach((record) => {
                const key = record.transaction_date;
                if (!byDate.has(key)) {
                    byDate.set(key, { tithe: 0, fpGiven: 0, loveGift: 0, pledge: 0 });
                }
                const dayEntry = byDate.get(key)!;
                const amount = toCentavos(record.amount);

                if (record.transaction_type === "tithe") dayEntry.tithe += amount;
                if (record.transaction_type === "faith_promise") dayEntry.fpGiven += amount;
                if (record.transaction_type === "love_gift") dayEntry.loveGift += amount;
                if (record.transaction_type === "pledge") dayEntry.pledge += amount;
            });

            const annualFpGoal = Number(annualCommitmentByMember[entry.member.id]) || 0;
            const months: MonthStatement[] = sundayMonths.map((dates, monthIndex) => {
                const keys = new Set(dates.map(toIsoDate));
                entry.records.forEach((record) => {
                    if (Number(record.transaction_date.slice(0, 4)) === year && Number(record.transaction_date.slice(5, 7)) - 1 === monthIndex) keys.add(record.transaction_date);
                });
                const rows: SundayRow[] = [...keys].sort().map((key) => {
                    const dayEntry = byDate.get(key) || { tithe: 0, fpGiven: 0, loveGift: 0, pledge: 0 };

                    return {
                        date: key,
                        day: Number(key.slice(8, 10)),
                        tithe: fromCentavos(dayEntry.tithe),
                        fpGiven: fromCentavos(dayEntry.fpGiven),
                        loveGift: fromCentavos(dayEntry.loveGift),
                        pledge: fromCentavos(dayEntry.pledge)
                    };
                });

                const totals = rows.reduce(
                    (acc, row) => {
                        acc.tithe += row.tithe;
                        acc.loveGift += row.loveGift;
                        acc.pledge += row.pledge;
                        acc.fpGiven += row.fpGiven;
                        return acc;
                    },
                    { tithe: 0, loveGift: 0, pledge: 0, fpGiven: 0 }
                );

                return {
                    monthIndex,
                    monthLabel: monthNames[monthIndex],
                    rows,
                    totals
                };
            });

            const annualTotals = entry.records.reduce((totals, record) => {
                const amount = toCentavos(record.amount);
                if (record.transaction_type === "tithe") totals.tithe += amount;
                if (record.transaction_type === "faith_promise") totals.fpGiven += amount;
                if (record.transaction_type === "love_gift") totals.loveGift += amount;
                if (record.transaction_type === "pledge") totals.pledge += amount;
                return totals;
            }, { tithe: 0, fpGiven: 0, loveGift: 0, pledge: 0 });
            const yearTithe = fromCentavos(annualTotals.tithe);
            const yearLoveGift = fromCentavos(annualTotals.loveGift);
            const yearPledge = fromCentavos(annualTotals.pledge);
            const fpGiven = fromCentavos(annualTotals.fpGiven);
            const fpBalance = annualCommitmentByMember[entry.member.id] === undefined
                ? null
                : fromCentavos(toCentavos(annualFpGoal) - (creditedPaymentsByMember[entry.member.id] || 0));
            const weeks = commitmentWeeksByMember[entry.member.id] || 52;
            const fpPerSunday52 = annualFpGoal > 0 ? annualFpGoal / weeks : 0;

            result[entry.member.id] = {
                months,
                annualFpGoal,
                fpPerSunday52,
                fpGiven,
                fpBalance,
                yearTithe,
                yearLoveGift,
                yearPledge,
            };
        });

        return result;
    }, [reportData, annualCommitmentByMember, commitmentWeeksByMember, creditedPaymentsByMember, year]);

    const drawMonthBlockPdf = (
        pdf: jsPDF,
        month: MonthStatement,
        x: number,
        yStart: number,
        width: number,
        pageHeight: number
    ) => {
        let y = yStart;
        const dayCol = 16;
        const valueColumns = [
            { key: "tithe" as const, label: "TITHE" },
            { key: "fpGiven" as const, label: "FP" },
            ...(includeLoveGifts ? [{ key: "loveGift" as const, label: "LOVE" }] : []),
            ...(includePledges ? [{ key: "pledge" as const, label: "PLEDGE" }] : [])
        ];
        const valueCol = (width - dayCol) / valueColumns.length;
        const rowH = 2.1;

        if (y > pageHeight - 45) {
            pdf.addPage();
            y = 12;
        }

        pdf.setFillColor(241, 245, 249);
        pdf.rect(x, y, width, 3.6, "F");
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(6.2);
        pdf.setTextColor(30, 41, 59);
        pdf.text(month.monthLabel, x + 1.5, y + 2.5);
        y += 3.8;

        pdf.setFillColor(30, 41, 59);
        pdf.rect(x, y, width, 3.2, "F");
        pdf.setFontSize(5.2);
        pdf.setTextColor(255, 255, 255);
        pdf.text("DAY", x + 1.3, y + 2.2);
        valueColumns.forEach((col, idx) => {
            pdf.text(col.label, x + dayCol + (valueCol * (idx + 1)) - 1.2, y + 2.2, { align: "right" });
        });
        y += 3.4;

        pdf.setFont("helvetica", "normal");
        pdf.setTextColor(15, 23, 42);
        pdf.setFontSize(5.2);

        month.rows.forEach((row) => {
            pdf.setDrawColor(226, 232, 240);
            pdf.setLineWidth(0.2);
            pdf.line(x, y + rowH - 0.2, x + width, y + rowH - 0.2);

            pdf.text(String(row.day), x + 1.5, y + 1.55);
            valueColumns.forEach((col, idx) => {
                const amount = col.key === "tithe"
                    ? row.tithe
                    : col.key === "fpGiven"
                        ? row.fpGiven
                        : col.key === "loveGift"
                            ? row.loveGift
                            : row.pledge;
                pdf.text(formatAmount(amount), x + dayCol + (valueCol * (idx + 1)) - 1.2, y + 1.55, { align: "right" });
            });

            y += rowH;
        });

        pdf.setFillColor(248, 250, 252);
        pdf.rect(x, y, width, 3.1, "F");
        pdf.setFont("helvetica", "bold");
        pdf.setTextColor(30, 41, 59);
        pdf.text("TOTAL", x + 1.5, y + 2.2);
        valueColumns.forEach((col, idx) => {
            const amount = col.key === "tithe"
                ? month.totals.tithe
                : col.key === "fpGiven"
                    ? month.totals.fpGiven
                    : col.key === "loveGift"
                        ? month.totals.loveGift
                        : month.totals.pledge;
            pdf.text(formatAmount(amount), x + dayCol + (valueCol * (idx + 1)) - 1.2, y + 2.2, { align: "right" });
        });

        return y + 4;
    };

    const handleDownloadPng = async () => {
        if (!reportRef.current || reportData.length !== 1) return;
        setGeneratingPng(true);
        const reportNode = reportRef.current;
        const originalTransform = reportNode.style.transform;
        try {
            reportNode.style.transform = "none";
            // Exact ISO A4 portrait at 300 DPI, independent of the preview zoom.
            const dataUrl = await htmlToImage.toPng(reportNode, {
                canvasWidth: 2480,
                canvasHeight: 3508,
                pixelRatio: 1,
                backgroundColor: "#ffffff",
                skipFonts: false
            });
            const link = document.createElement('a');
            const singleMember = reportData[0].member;
            link.download = buildIndividualStatementFilename(`${singleMember.first_name} ${singleMember.surname}`, year, "png");
            link.href = dataUrl;
            link.click();
        } catch (error) {
            console.error("PNG generation failed:", error);
            alert("Failed to generate PNG: " + (error as Error).message);
        } finally {
            reportNode.style.transform = originalTransform;
            setGeneratingPng(false);
        }
    };

    const handleDownloadCsv = () => {
        if (reportData.length !== 1) return;
        const entry = reportData[0];
        const escapeCsv = (value: unknown) => {
            let text = String(value ?? "");
            if (/^[=+@\-]/.test(text)) text = `'${text}`;
            return `"${text.replace(/"/g, '""')}"`;
        };
        const rows = [
            ["Member", `${entry.member.first_name} ${entry.member.surname}`],
            ["Member ID", entry.member.member_number || entry.member.id],
            ["Fiscal year", year],
            [],
            ["Transaction reference", "Transaction date", "Category", "Amount (PHP)", "Description", "Status"],
            ...[...entry.records].sort((a, b) => a.transaction_date.localeCompare(b.transaction_date) || a.id.localeCompare(b.id)).map((record) => [
                record.id,
                record.transaction_date,
                record.transaction_type,
                Number(record.amount).toFixed(2),
                record.pledge_purpose || record.description || record.notes || "",
                "Posted"
            ])
        ];
        const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = buildIndividualCsvFilename(`${entry.member.first_name} ${entry.member.surname}`, year);
        link.click();
        URL.revokeObjectURL(url);
    };

    const handleDownloadPdf = async () => {
        setGeneratingPdf(true);
        try {
            if (reportData.length === 0) return;

            const pdf = new jsPDF("p", "mm", "a4");
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const margin = 12;
            const contentWidth = pageWidth - margin * 2;

            reportData.forEach((entry, index) => {
                const statement = statementsByMember[entry.member.id];
                if (!statement) return;
                if (index > 0) pdf.addPage();

                let y = margin;

                pdf.setFont("helvetica", "bold");
                pdf.setFontSize(14);
                pdf.setTextColor(15, 23, 42);
                pdf.text((churchSettings.church_name || "Bible Baptist Church").toUpperCase(), pageWidth / 2, y, { align: "center" });
                y += 4.8;

                pdf.setFont("helvetica", "normal");
                pdf.setFontSize(7);
                pdf.setTextColor(100, 116, 139);
                const address = (churchSettings.church_address || "").trim();
                if (address) {
                    pdf.text(address, pageWidth / 2, y, { align: "center" });
                    y += 4;
                }

                pdf.setDrawColor(148, 163, 184);
                pdf.setLineWidth(0.35);
                pdf.line(margin, y, pageWidth - margin, y);
                y += 6;

                pdf.setFont("helvetica", "bold");
                pdf.setFontSize(9.5);
                pdf.setTextColor(15, 23, 42);
                pdf.text("INDIVIDUAL FINANCIAL STATEMENT", pageWidth / 2, y, { align: "center" });
                y += 4;

                pdf.setFont("helvetica", "normal");
                pdf.setFontSize(7);
                pdf.setTextColor(100, 116, 139);
                pdf.text(`Fiscal Year ${year}`, pageWidth / 2, y, { align: "center" });
                y += 8;

                pdf.setFont("helvetica", "bold");
                pdf.setTextColor(15, 23, 42);
                pdf.setFontSize(7);
                pdf.text("MEMBER NAME", margin, y);
                pdf.text("FAITH PROMISE / WEEK", pageWidth - margin, y, { align: "right" });
                y += 4;

                pdf.setFontSize(11);
                pdf.text(`${entry.member.first_name} ${entry.member.surname}`, margin, y);
                pdf.setFont("helvetica", "normal");
                pdf.setFontSize(6.5);
                pdf.setTextColor(100, 116, 139);
                pdf.text(`Member ID: ${entry.member.member_number || entry.member.id}`, margin, y + 3.5);
                pdf.setTextColor(37, 99, 235);
                pdf.text(statement.annualFpGoal > 0 ? `P${formatAmount(statement.fpPerSunday52, false)}` : "No active commitment", pageWidth - margin, y, { align: "right" });
                y += 8;

                const columnGap = 3;
                const columnWidth = (contentWidth - columnGap * 2) / 3;
                const monthColumnY = [y, y, y];
                statement.months.forEach((month, monthIndex) => {
                    const column = Math.floor(monthIndex / 4);
                    monthColumnY[column] = drawMonthBlockPdf(pdf, month, margin + column * (columnWidth + columnGap), monthColumnY[column], columnWidth, pageHeight);
                });

                let ySummary = Math.max(...monthColumnY) + 2;

                pdf.setDrawColor(148, 163, 184);
                pdf.setLineWidth(0.35);
                pdf.line(margin, ySummary, pageWidth - margin, ySummary);
                ySummary += 5;

                pdf.setFont("helvetica", "bold");
                pdf.setFontSize(8.3);
                pdf.setTextColor(15, 23, 42);
                pdf.text("FINANCIAL SUMMARY", margin, ySummary);

                const summaryStartY = ySummary;
                ySummary += 4.2;
                pdf.setFont("helvetica", "normal");
                pdf.setFontSize(7.4);
                pdf.text(`Total Tithes: P${formatAmount(statement.yearTithe, false)}`, margin, ySummary);
                ySummary += 3.7;
                pdf.text(`Total Faith Promise Given: P${formatAmount(statement.fpGiven, false)}`, margin, ySummary);
                ySummary += 3.7;
                if (includeLoveGifts) {
                    pdf.text(`Total Love Gifts: P${formatAmount(statement.yearLoveGift, false)}`, margin, ySummary);
                    ySummary += 3.7;
                }
                if (includePledges) pdf.text(`Total Pledges: P${formatAmount(statement.yearPledge, false)}`, margin, ySummary);

                const boxX = pageWidth - margin - 62;
                const boxY = summaryStartY + 2;
                pdf.setFont("helvetica", "bold");
                pdf.setFontSize(7);
                pdf.setTextColor(100, 116, 139);
                pdf.text("FAITH PROMISE BALANCE", boxX + 31, boxY, { align: "center" });

                pdf.setFillColor(254, 242, 242);
                pdf.setDrawColor(254, 226, 226);
                pdf.roundedRect(boxX, boxY + 1.5, 62, 9.5, 2, 2, "FD");
                pdf.setFontSize(11);
                pdf.setTextColor(statement.fpBalance != null && statement.fpBalance < 0 ? 21 : 220, statement.fpBalance != null && statement.fpBalance < 0 ? 128 : 38, statement.fpBalance != null && statement.fpBalance < 0 ? 61 : 38);
                pdf.text(statement.fpBalance == null ? "No Active Commitment" : `P${formatAmount(statement.fpBalance, false)}`, boxX + 31, boxY + 7.8, { align: "center" });

                const generatedDate = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date());
                const preparedBy = user?.email || "Treasury";
                const noteText = `Ref: BBC-IFS-${year}-${entry.member.member_number || entry.member.id.slice(0, 8)}  |  Generated ${generatedDate}  |  Prepared by ${preparedBy}`;
                pdf.setFont("helvetica", "normal");
                pdf.setFontSize(6.5);
                pdf.setTextColor(100, 116, 139);
                pdf.text(noteText, margin, pageHeight - 9);
            });

            pdf.save(reportData.length === 1
                ? buildIndividualStatementFilename(`${reportData[0].member.first_name} ${reportData[0].member.surname}`, year, "pdf")
                : buildAllMembersStatementFilename(year));
        } catch (error) {
            console.error("PDF generation failed:", error);
            alert("Failed to generate PDF: " + (error as Error).message);
        } finally {
            setGeneratingPdf(false);
        }
    };

    const renderMonthTable = (month: MonthStatement) => {
        return (
            <div key={month.monthIndex} className="border border-slate-300 rounded-sm overflow-hidden">
                <div className="bg-slate-100 text-slate-900 text-[9px] font-bold tracking-widest px-1.5 py-0.5 border-b border-slate-200">
                    {month.monthLabel}
                </div>
                <table className="w-full text-[9px] table-fixed border-collapse">
                    <thead>
                        <tr className="bg-slate-900 text-white uppercase text-[8px]">
                            <th className="text-left px-1.5 py-0.5 w-7">Day</th>
                            <th className="text-right px-1.5 py-0.5">Tithe</th>
                            <th className="text-right px-1.5 py-0.5">FP</th>
                            {includeLoveGifts && <th className="text-right px-1.5 py-0.5">Love</th>}
                            {includePledges && <th className="text-right px-1.5 py-0.5">Pledge</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {month.rows.map((row) => (
                            <tr key={row.date} className="border-b border-gray-100 last:border-b-0">
                                <td className="px-1.5 py-0.5 text-slate-700 font-semibold">{row.day}</td>
                                <td className="px-1.5 py-0.5 text-right">{formatAmount(row.tithe)}</td>
                                <td className="px-1.5 py-0.5 text-right text-blue-700">{formatAmount(row.fpGiven)}</td>
                                {includeLoveGifts && <td className="px-1.5 py-0.5 text-right">{formatAmount(row.loveGift)}</td>}
                                {includePledges && <td className="px-1.5 py-0.5 text-right">{formatAmount(row.pledge)}</td>}
                            </tr>
                        ))}
                        <tr className="bg-slate-50 border-t border-slate-300 font-bold text-slate-900">
                            <td className="px-1.5 py-0.5">TOT</td>
                            <td className="px-1.5 py-0.5 text-right">{formatAmount(month.totals.tithe)}</td>
                            <td className="px-1.5 py-0.5 text-right text-blue-700">{formatAmount(month.totals.fpGiven)}</td>
                            {includeLoveGifts && <td className="px-1.5 py-0.5 text-right">{formatAmount(month.totals.loveGift)}</td>}
                            {includePledges && <td className="px-1.5 py-0.5 text-right">{formatAmount(month.totals.pledge)}</td>}
                        </tr>
                    </tbody>
                </table>
            </div>
        );
    };

    return (
        <div className="min-h-screen bg-[var(--color-bg)]">
            <div className="space-y-4 border-b border-[var(--color-border)] bg-white px-4 py-4 sm:px-6 print:hidden">
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="flex items-center gap-2 text-xl font-semibold text-[var(--color-text-main)]"><Printer size={18} className="text-blue-700" /> Financial Statements</h1>
                        <p className="mt-1 text-sm text-[var(--color-text-muted)]">Configure the fiscal year and members, then export or print the A4 preview.</p>
                    </div>
                    <button
                        onClick={() => window.history.back()}
                        className="text-sm font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-text-main)] flex items-center gap-1 transition-colors"
                    >
                        <ArrowLeft size={16} /> Back
                    </button>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div className="space-y-2">
                        <label htmlFor="statement-year" className="text-xs font-semibold text-[var(--color-text-muted)]">Fiscal year</label>
                        <select
                            id="statement-year"
                            value={year}
                            onChange={(e) => setYear(parseInt(e.target.value, 10))}
                            className="form-control"
                        >
                            {yearOptions.map((optionYear) => (
                                <option key={optionYear} value={optionYear}>{optionYear}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="statement-member" className="text-xs font-semibold text-[var(--color-text-muted)]">Member</label>
                        <input
                            type="search"
                            value={memberSearch}
                            onChange={(event) => setMemberSearch(event.target.value)}
                            placeholder="Search name, member number, or ID"
                            aria-label="Search members by name, member number, or ID"
                            className="form-control"
                        />
                        <select
                            id="statement-member"
                            value={selectedMemberId}
                            onChange={(e) => setSelectedMemberId(e.target.value)}
                            className="form-control"
                        >
                            <option value="all">-- Print All Contributors --</option>
                            {visibleMembers.map((member) => (
                                <option key={member.id} value={member.id}>{member.member_number ? `${member.member_number} · ` : ""}{member.surname}, {member.first_name}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="statement-member-status" className="text-xs font-semibold text-[var(--color-text-muted)]">Member status</label>
                        <select id="statement-member-status" value={memberStatusFilter} onChange={(event) => setMemberStatusFilter(event.target.value as typeof memberStatusFilter)} className="form-control">
                            <option value="all">All statuses</option>
                            <option value="active">Active members</option>
                            <option value="inactive">Inactive members</option>
                        </select>
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--color-border)] bg-gray-50 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeLoveGifts}
                                onChange={(event) => setIncludeLoveGifts(event.target.checked)}
                                className="h-4 w-4 rounded border-gray-300 text-[var(--color-primary)] focus:ring-[var(--color-primary)]"
                            />
                            <span className="text-sm font-semibold text-[var(--color-text-main)]">Show Love Gifts</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includePledges}
                                onChange={(event) => setIncludePledges(event.target.checked)}
                                className="h-4 w-4 rounded border-gray-300 text-[var(--color-primary)] focus:ring-[var(--color-primary)]"
                            />
                            <span className="text-sm font-semibold text-[var(--color-text-main)]">Show Pledges</span>
                        </label>
                    </div>

                    <div className="flex items-center gap-2">
                        <button onClick={() => void generateReport()} disabled={loading} className="btn-secondary flex items-center gap-2" aria-label="Refresh statement data">
                            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
                        </button>
                        <button onClick={() => window.print()} disabled={loading || reportData.length !== 1} className="btn-secondary flex items-center gap-2">
                            <Printer size={16} /> Print
                        </button>
                        <button onClick={handleDownloadCsv} disabled={loading || reportData.length !== 1} className="btn-secondary flex items-center gap-2">
                            <FileDown size={16} /> CSV
                        </button>
                        <button
                            onClick={handleDownloadPng}
                            disabled={generatingPng || loading || reportData.length !== 1}
                            className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 px-4 py-2 rounded-none font-bold flex items-center gap-2 transition-colors disabled:opacity-50"
                        >
                            {generatingPng ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                            PNG (single member)
                        </button>
                        <button
                            onClick={handleDownloadPdf}
                            disabled={generatingPdf || loading || reportData.length === 0}
                            className="btn-primary flex items-center gap-2"
                        >
                            {generatingPdf ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                            Download PDF
                        </button>
                    </div>
                </div>
            </div>

            <div className="bg-gray-200 border-b border-gray-300 px-6 py-2 flex items-center justify-end gap-2 print:hidden">
                <span className="text-xs font-medium text-gray-600">Preview Zoom:</span>
                {[0.75, 1, 1.25].map((z) => (
                    <button
                        key={z}
                        type="button"
                        onClick={() => setPreviewZoom(z)}
                        className={`px-2 py-0.5 text-xs rounded ${previewZoom === z ? "bg-slate-900 text-white" : "bg-white text-gray-700 border border-gray-300"}`}
                    >
                        {Math.round(z * 100)}%
                    </button>
                ))}
            </div>

            <div className="statement-print-shell flex justify-center bg-gray-100 p-6 min-h-screen overflow-auto print:block print:bg-white print:p-0">
                <div
                    ref={reportRef}
                    className="statement-print-canvas w-[210mm] bg-white text-black shadow-2xl transition-transform"
                    style={{ transform: `scale(${previewZoom})`, transformOrigin: "top center" }}
                >
                    {loading ? (
                        <div className="text-center py-20 text-gray-400">Generating Report...</div>
                    ) : reportData.length === 0 ? (
                        <div className="text-center py-20 text-gray-400">No records found for this criteria.</div>
                    ) : (
                        reportData.map((entry) => {
                            const statement = statementsByMember[entry.member.id];
                            if (!statement) return null;

                            return (
                                <div
                                    key={entry.member.id}
                                    className="statement-print-page w-[210mm] h-[297mm] p-[8mm] flex flex-col justify-between overflow-hidden border-b border-dashed border-gray-200 last:border-0"
                                >
                                    <div>
                                        <div className="text-center border-b border-slate-400 pb-2">
                                            <h1 className="text-xl font-black uppercase tracking-wide text-slate-900">{churchSettings.church_name}</h1>
                                            {churchSettings.church_address && (
                                                <p className="text-[10px] text-slate-600">{churchSettings.church_address}</p>
                                            )}
                                            <p className="text-xs font-bold uppercase tracking-wider text-slate-800 mt-1">
                                                Individual Financial Statement — Fiscal Year {year}
                                            </p>
                                        </div>

                                        <div className="mt-2.5 flex justify-between items-end">
                                            <div>
                                                <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Member Name</p>
                                                <p className="text-lg font-black text-slate-900 leading-tight">{entry.member.first_name} {entry.member.surname}</p>
                                                <p className="text-[9px] text-slate-600">Member ID: {entry.member.member_number || entry.member.id}</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Faith Promise / Week</p>
                                                <p className="text-lg font-black text-[var(--color-primary)] leading-tight">{statement.annualFpGoal > 0 ? `P${formatAmount(statement.fpPerSunday52, false)}` : "No active commitment"}</p>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2.5 mt-3">
                                            {statement.months.map(renderMonthTable)}
                                        </div>
                                    </div>

                                    <div className="mt-2 border-t-2 border-slate-700 pt-2">
                                        <div className="grid grid-cols-2 gap-4 items-center">
                                            <div className="text-[11px] leading-snug">
                                                <p className="text-xs font-black uppercase text-slate-900 mb-0.5">Financial Summary</p>
                                                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
                                                    <p>Total Tithes: <span className="font-bold">P{formatAmount(statement.yearTithe, false)}</span></p>
                                                    <p>Faith Promise Given: <span className="font-bold text-[var(--color-primary)]">P{formatAmount(statement.fpGiven, false)}</span></p>
                                                    {includeLoveGifts && <p>Love Gifts: <span className="font-bold">P{formatAmount(statement.yearLoveGift, false)}</span></p>}
                                                    {includePledges && <p>Pledges: <span className="font-bold">P{formatAmount(statement.yearPledge, false)}</span></p>}
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-[9px] uppercase tracking-widest text-slate-500 font-bold">Faith Promise Balance</p>
                                                <div className={`mt-0.5 inline-block border px-4 py-1 ${statement.fpBalance != null && statement.fpBalance < 0 ? "bg-emerald-50 border-emerald-100" : "bg-red-50 border-red-100"}`}>
                                                    <p className={`text-xl font-black ${statement.fpBalance != null && statement.fpBalance < 0 ? "text-emerald-700" : "text-red-600"}`}>{statement.fpBalance == null ? "No Active Commitment" : `P${formatAmount(statement.fpBalance, false)}`}</p>
                                                </div>
                                            </div>
                                        </div>

                                        <p className="mt-1.5 text-[9px] text-slate-500 text-center">
                                            Ref: BBC-IFS-{year}-{entry.member.member_number || entry.member.id.slice(0, 8)} · Generated {new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date())} · Prepared by {user?.email || "Treasury"}
                                        </p>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
};

export default FinancialReportPrint;
