import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

export type A4Orientation = "portrait" | "landscape";
export type A4Dpi = 150 | 200 | 300;
export type A4ImageFormat = "png" | "jpeg";

export const A4_DIMENSIONS_MM: Record<A4Orientation, { width: number; height: number }> = {
    portrait: { width: 210, height: 297 },
    landscape: { width: 297, height: 210 }
};

export const A4_DIMENSIONS_PX: Record<A4Dpi, Record<A4Orientation, { width: number; height: number }>> = {
    150: {
        portrait: { width: 1240, height: 1754 },
        landscape: { width: 1754, height: 1240 }
    },
    200: {
        portrait: { width: 1654, height: 2339 },
        landscape: { width: 2339, height: 1654 }
    },
    300: {
        portrait: { width: 2480, height: 3508 },
        landscape: { width: 3508, height: 2480 }
    }
};

export const exportElementToA4Image = async (
    element: HTMLElement,
    options: {
        orientation: A4Orientation;
        dpi: A4Dpi;
        format: A4ImageFormat;
        filename: string;
    }
): Promise<{ width: number; height: number }> => {
    const target = A4_DIMENSIONS_PX[options.dpi][options.orientation];
    const rect = element.getBoundingClientRect();
    const scale = target.width / Math.max(rect.width, 1);

    const canvas = await html2canvas(element, {
        scale,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false
    });

    // Normalize output canvas to exact ISO A4 pixel dimensions
    const outputCanvas = document.createElement("canvas");
    outputCanvas.width = target.width;
    outputCanvas.height = target.height;
    const ctx = outputCanvas.getContext("2d");
    if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(canvas, 0, 0, target.width, target.height);
    }

    const mimeType = options.format === "jpeg" ? "image/jpeg" : "image/png";
    const dataUrl = outputCanvas.toDataURL(mimeType, 0.95);

    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `${options.filename}.${options.format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    return { width: outputCanvas.width, height: outputCanvas.height };
};

export const exportElementToA4Pdf = async (
    element: HTMLElement,
    options: {
        orientation: A4Orientation;
        filename: string;
    }
): Promise<void> => {
    const mm = A4_DIMENSIONS_MM[options.orientation];
    const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false
    });

    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF({
        orientation: options.orientation,
        unit: "mm",
        format: "a4"
    });

    const imgWidth = mm.width;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
    heightLeft -= mm.height;

    while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage("a4", options.orientation);
        pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
        heightLeft -= mm.height;
    }

    pdf.save(`${options.filename}.pdf`);
};

export const exportTransactionsToCsv = (
    rows: Array<{
        date: string;
        member_name: string;
        tithe: number;
        faith_promise: number;
        love_gift: number;
        pledge: number;
        total: number;
    }>,
    filename: string
): void => {
    const headers = ["Date", "Member", "Tithes", "Faith Promise", "Love Gift", "Pledge", "Total"];
    const escapeCsv = (val: string | number) => {
        const str = String(val);
        return str.includes(",") || str.includes('"') ? `"${str.replace(/"/g, '""')}"` : str;
    };

    const lines = [
        headers.join(","),
        ...rows.map((r) =>
            [
                escapeCsv(r.date),
                escapeCsv(r.member_name),
                r.tithe.toFixed(2),
                r.faith_promise.toFixed(2),
                r.love_gift.toFixed(2),
                r.pledge.toFixed(2),
                r.total.toFixed(2)
            ].join(",")
        )
    ];

    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};
