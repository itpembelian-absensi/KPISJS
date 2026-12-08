import type { DailyReportDetail, DailyReportKind, Department } from "./types";

export const REPORT_AREAS = [
  ["JKU", "Jakarta Utara"],
  ["JKS", "Jakarta Selatan"],
  ["JKT", "Jakarta Timur"],
  ["JKB", "Jakarta Barat"],
  ["JKP", "Jakarta Pusat"],
  ["JBT", "Jabodetabek luar Jakarta"],
  ["JABAR", "Jawa Barat"],
  ["SUMATRA", "Sumatra"],
  ["KALIMANTAN", "Kalimantan"],
  ["SULAWESI", "Sulawesi"],
] as const;

export const PIPELINE_STATUS = [
  ["PROSPECT", "Prospect"],
  ["DISCOVERY", "Discovery"],
  ["NEGOTIATION", "Negotiation"],
  ["WIN", "Win"],
  ["LOST", "Lost"],
] as const;

export const WEEKDAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

export const SALES_REGIONS = [
  "Jabodetabek",
  "Jawa Barat",
  "Sumatra",
  "Kalimantan",
  "Sulawesi",
];

const SALES_TIMES = ["08:00", "10:00", "13:00", "15:00", "16:00"];

export function dailyReportKinds(
  department: Pick<Department, "code" | "name"> | null | undefined,
): DailyReportKind[] {
  const text = `${department?.code ?? ""} ${department?.name ?? ""}`.toLowerCase();
  const kinds: DailyReportKind[] = [];
  if (/sales|lapangan|penjualan/.test(text)) kinds.push("sales");
  if (/market/.test(text)) kinds.push("marketing");
  return kinds;
}

export function reportTitle(kind: DailyReportKind): string {
  return kind === "sales"
    ? "FORM LAPORAN HARIAN -- SALES LAPANGAN"
    : "FORM LAPORAN HARIAN -- MARKETING / IN-HOUSE SALES";
}

export function emptyDailyReport(kind: DailyReportKind): DailyReportDetail {
  return {
    kind,
    nama: "",
    tanggal: "",
    areaHariIni: "",
    hariKe: "",
    wilayah: "",
    kota: "",
    channelUtama: "",
    hari: "",
    visitAktual: "",
    followUpAktual: "",
    quotationAktual: "",
    newJabodetabekAktual: "",
    newJabodetabekName: "",
    newLuarKotaAktual: "",
    newLuarKotaName: "",
    contactAktual: "",
    leadJabodetabekAktual: "",
    leadLuarKotaAktual: "",
    visits: Array.from({ length: 3 }, () => ({
      customer: "",
      area: "",
      jenis: "Visit",
      visitNo: "",
      status: "",
      result: "",
      next: "",
    })),
    contacts: Array.from({ length: 3 }, () => ({
      customer: "",
      area: "",
      channel: "WA/Tlp",
      status: "",
      result: "",
      next: "",
    })),
    deals: Array.from({ length: 2 }, () => ({
      customer: "",
      area: "",
      product: "",
      qty: "",
      omset: "",
    })),
    plans: SALES_TIMES.map((time) => ({ time, place: "", purpose: "" })),
    followUps: Array.from({ length: 3 }, () => ({ priority: "", reason: "" })),
    prospects: Array.from({ length: 3 }, () => ({ name: "", source: "", plan: "" })),
    omsetTotal: "",
    omsetTarget: "",
    omsetKurangHari: "",
    omsetKurangBulan: "",
  };
}

export function parseDailyReport(raw: string | null | undefined): DailyReportDetail | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DailyReportDetail>;
    if (parsed.kind !== "sales" && parsed.kind !== "marketing") return null;
    return { ...emptyDailyReport(parsed.kind), ...parsed, kind: parsed.kind };
  } catch {
    return null;
  }
}

function line(label: string, value: string | undefined): string | null {
  const text = value?.trim() ?? "";
  if (!text) return null;
  return `${label}: ${text}`;
}

export function summarizeDailyReport(detail: DailyReportDetail): string {
  const lines: string[] = [];
  const push = (label: string, value: string | undefined) => {
    const row = line(label, value);
    if (row) lines.push(row);
  };
  push("Nama", detail.nama);
  push("Area hari ini", detail.areaHariIni);
  push("Hari ke", detail.hariKe);
  push("Wilayah", detail.wilayah);
  push("Kota", detail.kota);
  push("Channel", detail.channelUtama);
  push("Hari", detail.hari);
  push("Visit", detail.visitAktual);
  push("Follow-up", detail.followUpAktual);
  push("Quotation", detail.quotationAktual);
  push("Customer baru Jabodetabek", detail.newJabodetabekAktual);
  push("Nama lead Jabodetabek", detail.newJabodetabekName);
  push("Customer baru luar kota", detail.newLuarKotaAktual);
  push("Nama lead luar kota", detail.newLuarKotaName);
  push("Total kontak", detail.contactAktual);
  push("Lead Jabodetabek", detail.leadJabodetabekAktual);
  push("Lead luar kota", detail.leadLuarKotaAktual);

  for (const visit of detail.visits) {
    if (!visit.customer.trim()) continue;
    lines.push(
      [
        `Kunjungan ${visit.customer}`,
        line("Area", visit.area),
        line("Jenis", visit.jenis),
        line("Kunjungan ke", visit.visitNo),
        line("Status", visit.status),
        line("Hasil", visit.result),
        line("Next action", visit.next),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  for (const contact of detail.contacts) {
    if (!contact.customer.trim()) continue;
    lines.push(
      [
        `Kontak ${contact.customer}`,
        line("Area", contact.area),
        line("Channel", contact.channel),
        line("Status", contact.status),
        line("Hasil", contact.result),
        line("Next action", contact.next),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  for (const deal of detail.deals) {
    if (!deal.customer.trim() && !deal.product.trim()) continue;
    lines.push(
      [
        `Deal ${deal.customer || deal.product}`,
        line("Area", deal.area),
        line("Produk", deal.product),
        line("Qty", deal.qty),
        line("Omset", deal.omset),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  push("Total omset", detail.omsetTotal);
  push("Target omset", detail.omsetTarget);
  push("Kekurangan omset", detail.omsetKurangHari);
  push("Kekurangan omset bulan", detail.omsetKurangBulan);
  for (const plan of detail.plans) {
    if (!plan.place.trim() && !plan.purpose.trim()) continue;
    lines.push(
      [`Rencana ${plan.time} ${plan.place}`.trim(), line("Tujuan", plan.purpose)]
        .filter(Boolean)
        .join("\n"),
    );
  }
  for (const item of detail.followUps) {
    if (!item.priority.trim()) continue;
    lines.push(
      [`Follow-up ${item.priority}`, line("Alasan", item.reason)].filter(Boolean).join("\n"),
    );
  }
  for (const item of detail.prospects) {
    if (!item.name.trim()) continue;
    lines.push(
      [
        `Prospek ${item.name}`,
        line("Sumber", item.source),
        line("Rencana", item.plan),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return lines.join("\n\n");
}
