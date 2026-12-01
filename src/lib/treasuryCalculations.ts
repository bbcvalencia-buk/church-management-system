/**
 * Centralized exact-decimal financial calculation utilities (PHP centavos).
 * Avoids IEEE-754 floating-point drift when summing Tithes and Faith Promise.
 */

export const toCentavos = (amount: number | string | null | undefined): number => {
    const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 100);
};

export const fromCentavos = (centavos: number): number => {
    return centavos / 100;
};

export const sumAmounts = (amounts: Array<number | string | null | undefined>): number => {
    const totalCentavos = amounts.reduce<number>((acc, val) => acc + toCentavos(val), 0);
    return fromCentavos(totalCentavos);
};

export const formatPHP = (amount: number): string => {
    return new Intl.NumberFormat('en-PH', {
        style: 'currency',
        currency: 'PHP',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(amount);
};

export interface BulkRowTotals {
    tithes: number;
    faithPromise: number;
    combined: number;
    titheCount: number;
    faithPromiseCount: number;
}

export const calculateBulkTotals = (
    rows: Array<{ tithe: number | string; faith_promise: number | string }>
): BulkRowTotals => {
    let titheCentavos = 0;
    let fpCentavos = 0;
    let titheCount = 0;
    let fpCount = 0;

    for (const row of rows) {
        const t = toCentavos(row.tithe);
        const fp = toCentavos(row.faith_promise);
        if (t > 0) {
            titheCentavos += t;
            titheCount += 1;
        }
        if (fp > 0) {
            fpCentavos += fp;
            fpCount += 1;
        }
    }

    return {
        tithes: fromCentavos(titheCentavos),
        faithPromise: fromCentavos(fpCentavos),
        combined: fromCentavos(titheCentavos + fpCentavos),
        titheCount,
        faithPromiseCount: fpCount
    };
};
