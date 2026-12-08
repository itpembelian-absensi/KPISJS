import PDFDocument from "pdfkit";
import { issueWithStatus, type FleetFilter, type FleetReport } from "./fleet-filter";

const COLUMNS: Array<{
  label: string;
  width: number;
  value: (row: FleetReport) => string;
}> = [
  { label: "Tanggal", width: 72, value: (row) => row.reportDate },
  { label: "Waktu laporan", width: 58, value: (row) => row.reportTime },
  { label: "No Pol", width: 68, value: (row) => row.plate },
  { label: "Sopir", width: 70, value: (row) => row.driver },
  { label: "Tipe", width: 64, value: (row) => row.vehicleType },
  { label: "Kendala", width: 228, value: (row) => issueWithStatus(row.issue, row.issueDone) },
  { label: "Jadwal kirim", width: 190, value: (row) => row.schedule },
];

function collectBuffers(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

export function fleetFilterLabel(filter: FleetFilter): string {
  const parts: string[] = [];
  if (filter.dari || filter.sampai) {
    parts.push(`${filter.dari || "..."} s.d. ${filter.sampai || "..."}`);
  }
  if (filter.nopol) parts.push(`No pol ${filter.nopol}`);
  if (filter.sopir) parts.push(`Sopir ${filter.sopir}`);
  if (filter.isi === "sisa") parts.push("Kendala belum dikerjakan");
  return parts.join(" · ") || "Semua laporan";
}

export async function fleetPdf(
  rows: FleetReport[],
  filter: FleetFilter = {},
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: 32,
  });
  const done = collectBuffers(doc);
  const left = doc.page.margins.left;
  const bottom = doc.page.height - doc.page.margins.bottom;

  doc.font("Helvetica-Bold").fontSize(16).fillColor("#13201c").text("Rekapan armada");
  doc.moveDown(0.2);
  doc
    .font("Helvetica")
    .fontSize(10)
    .fillColor("#5a6b64")
    .text(`${fleetFilterLabel(filter)} · ${rows.length} laporan`);
  doc.moveDown(0.6);

  let y = doc.y;
  const drawHeader = () => {
    doc.rect(left, y, COLUMNS.reduce((sum, column) => sum + column.width, 0), 20)
      .fill("#1F4E79");
    let x = left;
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#ffffff");
    for (const column of COLUMNS) {
      doc.text(column.label, x + 4, y + 5, {
        width: column.width - 8,
        height: 14,
        ellipsis: true,
      });
      x += column.width;
    }
    y += 20;
  };

  const ensureSpace = (height: number) => {
    if (y + height <= bottom) return;
    doc.addPage();
    y = doc.page.margins.top;
    drawHeader();
  };

  drawHeader();
  if (!rows.length) {
    doc.font("Helvetica").fontSize(10).fillColor("#5a6b64").text(
      "Tidak ada laporan untuk filter ini.",
      left,
      y + 8,
    );
  }

  rows.forEach((row, index) => {
    const values = COLUMNS.map((column) => column.value(row) || "");
    doc.font("Helvetica").fontSize(8);
    const height = Math.max(
      18,
      ...values.map((value, columnIndex) =>
        doc.heightOfString(value || " ", {
          width: COLUMNS[columnIndex].width - 8,
        }),
      ),
    ) + 8;
    ensureSpace(height);
    if (index % 2 === 1) {
      doc
        .rect(left, y, COLUMNS.reduce((sum, column) => sum + column.width, 0), height)
        .fill("#f7f9f8");
    }
    let x = left;
    doc.fillColor("#13201c");
    values.forEach((value, columnIndex) => {
      doc.text(value, x + 4, y + 4, {
        width: COLUMNS[columnIndex].width - 8,
      });
      x += COLUMNS[columnIndex].width;
    });
    y += height;
  });

  doc.end();
  return done;
}
