import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { absolutePathFromPublicUrl } from "./activity-photos";
import type { ActivityReportGroup } from "./activity-report";
import { attachmentSummary, type WorkReportRow } from "./work-report";

function collectBuffers(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

function ensureSpace(doc: PDFKit.PDFDocument, needed: number) {
  if (doc.y + needed > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
}

function drawRowPhotos(doc: PDFKit.PDFDocument, urls: string[]) {
  const embeddable = urls.filter((url) => {
    const abs = absolutePathFromPublicUrl(url);
    if (!abs || !fs.existsSync(abs)) return false;
    const ext = path.extname(abs).toLowerCase();
    return ext === ".jpg" || ext === ".jpeg" || ext === ".png";
  });
  if (embeddable.length === 0) return;

  const size = 52;
  const gap = 6;
  const needed = size + 10;
  ensureSpace(doc, needed);
  const startX = doc.page.margins.left;
  const startY = doc.y;
  let x = startX;
  const maxX = doc.page.width - doc.page.margins.right;
  for (const url of embeddable.slice(0, 6)) {
    const abs = absolutePathFromPublicUrl(url);
    if (!abs) continue;
    if (x + size > maxX) break;
    try {
      doc.image(abs, x, startY, { fit: [size, size] });
    } catch {
      continue;
    }
    x += size + gap;
  }
  doc.x = startX;
  doc.y = startY + size + 6;
}

type TableColumn = {
  label: string;
  width: number;
  value: (row: WorkReportRow, index: number) => string;
};

function reportColumns(includeTime: boolean): TableColumn[] {
  const no: TableColumn = {
    label: "No",
    width: 22,
    value: (_row, index) => String(index + 1),
  };
  const title: TableColumn = {
    label: "Kegiatan",
    width: includeTime ? 88 : 96,
    value: (row) => row.title,
  };
  const entity: TableColumn = {
    label: "Entity",
    width: includeTime ? 44 : 48,
    value: (row) => row.companyLabel,
  };
  const remark: TableColumn = {
    label: "Remark / Deskripsi",
    width: includeTime ? 88 : 108,
    value: (row) => row.remarkLabel,
  };
  const status: TableColumn = {
    label: "Status",
    width: includeTime ? 48 : 54,
    value: (row) => row.statusLabel,
  };
  const date: TableColumn = {
    label: "Tanggal",
    width: 54,
    value: (row) => row.dateLabel,
  };
  const time: TableColumn = {
    label: "From – To",
    width: 62,
    value: (row) => row.timeLabel,
  };
  const pic: TableColumn = {
    label: "PIC",
    width: includeTime ? 62 : 70,
    value: (row) => row.picLabel,
  };
  const project: TableColumn = {
    label: "Project",
    width: includeTime ? 78 : 86,
    value: (row) => row.projectLabel,
  };
  const scoreRule: TableColumn = {
    label: "Aturan skor KPI",
    width: includeTime ? 92 : 100,
    value: (row) => row.scoreRuleLabel,
  };
  if (!includeTime) {
    return [no, title, entity, remark, status, date, pic, project, scoreRule];
  }
  return [no, date, time, title, entity, remark, status, pic, project, scoreRule];
}

function tableWidth(columns: TableColumn[]) {
  return columns.reduce((sum, col) => sum + col.width, 0);
}

function cellTextHeight(
  doc: PDFKit.PDFDocument,
  text: string,
  width: number,
  fontSize: number,
) {
  doc.fontSize(fontSize);
  return doc.heightOfString(text || "—", {
    width: width - 8,
    lineGap: 1,
  });
}

function drawTableHeader(doc: PDFKit.PDFDocument, columns: TableColumn[]) {
  const left = doc.page.margins.left;
  const top = doc.y;
  const height = 18;
  let x = left;
  doc.save();
  doc.rect(left, top, tableWidth(columns), height).fill("#f1f5f9");
  doc.restore();
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#334155");
  for (const col of columns) {
    doc.rect(x, top, col.width, height).strokeColor("#cbd5e1").stroke();
    doc.text(col.label, x + 4, top + 5, {
      width: col.width - 8,
      lineBreak: false,
    });
    x += col.width;
  }
  doc.font("Helvetica");
  doc.x = left;
  doc.y = top + height;
}

function drawTableRow(
  doc: PDFKit.PDFDocument,
  row: WorkReportRow,
  index: number,
  columns: TableColumn[],
) {
  const left = doc.page.margins.left;
  const values = columns.map((col) => col.value(row, index) || "—");
  const contentHeight = Math.max(
    ...columns.map((col, i) =>
      cellTextHeight(doc, values[i], col.width, 8),
    ),
  );
  const height = Math.max(18, contentHeight + 8);
  if (doc.y + height > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
    drawTableHeader(doc, columns);
  }
  const top = doc.y;
  let x = left;
  doc.font("Helvetica").fontSize(8).fillColor("#0f172a");
  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i];
    doc.rect(x, top, col.width, height).strokeColor("#cbd5e1").stroke();
    doc.fillColor(col.label === "Remark / Deskripsi" ? "#475569" : "#0f172a");
    doc.text(values[i], x + 4, top + 4, {
      width: col.width - 8,
      lineGap: 1,
    });
    x += col.width;
  }
  doc.x = left;
  doc.y = top + height;
}

export async function buildActivityReportPdf(input: {
  groups: ActivityReportGroup[];
  companyName: string;
  departmentLabel: string;
  employeeName: string;
  username: string;
  periodLabel: string;
  progressLabel: string;
  generatedAt: string;
  includeTime?: boolean;
}): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: 28,
    info: {
      Title: "Laporan Kegiatan",
      Author: input.companyName || "SJS IT Systems",
    },
  });
  const done = collectBuffers(doc);

  doc
    .fontSize(9)
    .fillColor("#64748b")
    .text(input.companyName || "SJS");
  doc.moveDown(0.15);
  doc.fontSize(16).fillColor("#0f172a").text("Laporan Kegiatan");
  doc.moveDown(0.35);
  doc.fontSize(10).fillColor("#475569");
  doc.text(`Departemen: ${input.departmentLabel}`);
  doc.text(`Nama karyawan: ${input.employeeName}`);
  doc.text(`User: ${input.username}`);
  doc.text(`Periode: ${input.periodLabel}`);
  doc.text(`Status: ${input.progressLabel}`);
  doc.text(`Dicetak: ${input.generatedAt}`);
  doc.moveDown(0.8);

  const includeTime =
    input.includeTime ??
    input.groups.some((group) =>
      group.rows.some((row) => row.timeLabel && row.timeLabel !== "—"),
    );
  const columns = reportColumns(includeTime);

  for (const group of input.groups) {
    ensureSpace(doc, 64);
    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .fillColor("#0f172a")
      .text(`${group.label} (${group.rows.length})`);
    doc.moveDown(0.35);

    if (group.rows.length === 0) {
      doc.font("Helvetica").fontSize(9).fillColor("#64748b").text("Tidak ada data.");
      doc.moveDown(0.8);
      continue;
    }

    drawTableHeader(doc, columns);
    group.rows.forEach((row, index) => {
      drawTableRow(doc, row, index, columns);
      if (row.photoUrls.length || row.documents.length) {
        doc
          .font("Helvetica")
          .fontSize(8)
          .fillColor("#0f766e")
          .text(`Lampiran: ${attachmentSummary(row)}`, {
            width: tableWidth(columns),
          });
        drawRowPhotos(doc, row.photoUrls);
      }
    });
    doc.moveDown(0.7);
  }

  doc.end();
  return done;
}
