import React from "react";

interface Totals {
    tithe: number;
    faith_promise: number;
    love_gift: number;
    pledge: number;
    total: number;
}

interface TreasurySummaryCardsProps {
    totals: Totals;
    formatCurrency: (amount: number) => string;
    periodLabel?: string;
}

export const TreasurySummaryCards: React.FC<TreasurySummaryCardsProps> = ({ totals, formatCurrency, periodLabel }) => {
    const items = [
        { label: "Total Tithes", value: totals.tithe, color: "border-l-slate-700" },
        { label: "Faith Promise Received", value: totals.faith_promise, color: "border-l-blue-700" },
        { label: "Love Gifts", value: totals.love_gift, color: "border-l-emerald-700" },
        { label: "Pledges Received", value: totals.pledge, color: "border-l-amber-600" }
    ];

    return (
        <section aria-label="Contribution summary" className="space-y-2">
            {periodLabel && <p className="text-xs text-[var(--color-text-muted)]">Showing actual contributions for <span className="font-medium text-[var(--color-text-main)]">{periodLabel}</span></p>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {items.map((item) => (
                    <div key={item.label} className={`min-w-0 border border-[var(--color-border)] border-l-4 ${item.color} bg-white px-4 py-3`}>
                        <p className="text-xs font-medium text-[var(--color-text-muted)]">{item.label}</p>
                        <p className="mt-1 truncate text-xl font-semibold tabular-nums tracking-tight text-[var(--color-text-main)]">{formatCurrency(item.value)}</p>
                    </div>
                ))}
            </div>
        </section>
    );
};
