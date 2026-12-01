import React from "react";
import { DollarSign, CreditCard, PieChart } from "lucide-react";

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
}

export const TreasurySummaryCards: React.FC<TreasurySummaryCardsProps> = ({ totals, formatCurrency }) => {
    return (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-[var(--color-border)] border border-[var(--color-border)] mb-6">
            <div className="p-4 bg-white flex flex-col justify-between">
                <div className="flex justify-between items-center mb-2">
                    <p className="text-[11px] text-[var(--color-text-muted)] font-mono uppercase tracking-wider">Total Tithes</p>
                    <DollarSign size={14} className="text-gray-300" />
                </div>
                <h3 className="text-2xl font-semibold tracking-tight text-[var(--color-text-main)]">{formatCurrency(totals.tithe)}</h3>
            </div>

            <div className="p-4 bg-white flex flex-col justify-between">
                <div className="flex justify-between items-center mb-2">
                    <p className="text-[11px] text-[var(--color-text-muted)] font-mono uppercase tracking-wider">Faith Promise</p>
                    <CreditCard size={14} className="text-gray-300" />
                </div>
                <h3 className="text-2xl font-semibold tracking-tight text-blue-700">{formatCurrency(totals.faith_promise)}</h3>
            </div>

            <div className="p-4 bg-white flex flex-col justify-between">
                <div className="flex justify-between items-center mb-2">
                    <p className="text-[11px] text-[var(--color-text-muted)] font-mono uppercase tracking-wider">Love Gifts</p>
                    <PieChart size={14} className="text-gray-300" />
                </div>
                <h3 className="text-2xl font-semibold tracking-tight text-[var(--color-text-main)]">{formatCurrency(totals.love_gift)}</h3>
            </div>

            <div className="p-4 bg-white flex flex-col justify-between">
                <div className="flex justify-between items-center mb-2">
                    <p className="text-[11px] text-[var(--color-text-muted)] font-mono uppercase tracking-wider">Pledges</p>
                    <PieChart size={14} className="text-gray-300" />
                </div>
                <h3 className="text-2xl font-semibold tracking-tight text-[var(--color-text-main)]">{formatCurrency(totals.pledge)}</h3>
            </div>
        </div>
    );
};
