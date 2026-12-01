/**
 * Centralized export filename generator using Asia/Manila timezone (YYYY-MM-DD).
 */

export const getManilaIsoDate = (date: Date = new Date()): string => {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(date);
};

export const sanitizeFilenamePart = (raw: string): string => {
    return raw
        .trim()
        .replace(/\s+/g, "_")
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, "")
        .replace(/_+/g, "_")
        .replace(/^_+|_+$/g, "");
};

export const buildIndividualStatementFilename = (
    memberName: string,
    fiscalYear: number | string,
    ext: "pdf" | "png"
): string => {
    const safeName = sanitizeFilenamePart(memberName) || "Member";
    const exportDate = getManilaIsoDate();
    return `${safeName}_Individual_Financial_Statement_${fiscalYear}_${exportDate}.${ext}`;
};

export const buildIndividualCsvFilename = (
    memberName: string,
    fiscalYear: number | string
): string => {
    const safeName = sanitizeFilenamePart(memberName) || "Member";
    const exportDate = getManilaIsoDate();
    return `${safeName}_Financial_History_${fiscalYear}_${exportDate}.csv`;
};

export const buildAllMembersStatementFilename = (
    fiscalYear: number | string
): string => {
    const exportDate = getManilaIsoDate();
    return `Church_Financial_Statements_${fiscalYear}_${exportDate}.pdf`;
};
