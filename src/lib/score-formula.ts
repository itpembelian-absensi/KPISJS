import {
  DAILY_REPORT_SCALE_LABEL,
  LATENESS_SCALE_LABEL,
  VIOLATION_SCALE_LABEL,
} from "./discipline-score";
import {
  dataSourceBadgeLabel,
  METRIC_TYPE_LABEL,
  resolveIndicatorDataSource,
} from "./kpi-score-templates";
import { ACTIVITY_SCORE_SCALE_LABEL } from "./activity-score-metrics";
import { majuGroup, type MajuGroup } from "./kpi-maju";
import type { KpiFunction, KpiScoreIndicator } from "./types";

function isDisciplineFn(name: string) {
  return /kedisiplinan|kehadiran/i.test(name);
}

function formatBands(
  bands: Array<{ min: number; score: number; label?: string }> | undefined,
): string | null {
  if (!bands || bands.length === 0) return null;
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  const parts = sorted.slice(0, 4).map((b) => {
    const label = b.label || `≥${b.min}`;
    return `${label}→${b.score}`;
  });
  if (sorted.length > 4) parts.push("…");
  return parts.join(", ");
}

function indicatorFormulaLine(ind: KpiScoreIndicator): string {
  const src = dataSourceBadgeLabel(ind.metricType, ind.config);
  const target = ind.config.defaultTarget;
  const bands =
    formatBands(ind.config.bandsPercent) || formatBands(ind.config.bands);
  const metric = METRIC_TYPE_LABEL[ind.metricType];
  const source = resolveIndicatorDataSource(ind.metricType, ind.config);

  let how = metric;
  if (ind.metricType === "scale_percent") {
    how =
      target != null
        ? `% capaian vs target ${target} → skor skala`
        : "% capaian → skor skala";
  } else if (ind.metricType === "scale_count") {
    how =
      target != null
        ? `jumlah vs target ${target} → skor skala`
        : "jumlah capaian → skor skala";
  } else if (ind.metricType === "attendance") {
    const part = ind.config.disciplinePart;
    if (part === "attendance") how = "(hari hadir ÷ hari kerja) × 100";
    else if (part === "lateness")
      how = `skala per kali, target 0 (${LATENESS_SCALE_LABEL})`;
    else if (part === "daily_report")
      how = `Lapor WhatsApp, satu tanggal satu laporan kecuali hari libur. Target 100% (${DAILY_REPORT_SCALE_LABEL})`;
    else if (part === "violation")
      how = `target tidak ada (${VIOLATION_SCALE_LABEL})`;
    else how = "skor absensi 0–100";
  } else if (ind.metricType === "weighted_leaf") {
    how = "nilai 0–100";
  } else if (ind.metricType === "ratio") {
    const lower = ind.config.direction === "lower";
    how = lower
      ? target === 0
        ? "0 kejadian = 100, ada kejadian = 0"
        : `makin kecil makin baik, target ${target ?? "—"}`
      : target != null
        ? `realisasi ÷ target ${target} × 100, maksimal 100`
        : "realisasi ÷ target × 100. Target wajib diisi atasan, kalau kosong tidak dihitung";
  }

  if (source === "ticket") {
    const n = ind.name.toLowerCase();
    if (/sla/.test(n)) how = "% tiket selesai sesuai SLA → skor skala";
    else if (/response|respon/.test(n))
      how = "% first response ≤30 menit → skor skala";
    else if (/satisfaction|kepuasan/.test(n))
      how = "(avg rating÷5)×100 → skor skala";
    else if (/repeat/.test(n)) how = "% tiket non-repeat → skor skala";
  } else if (source === "activity") {
    how =
      `rata-rata kegiatan tertaut (${ACTIVITY_SCORE_SCALE_LABEL}) sesuai kata kunci judul`;
  }

  const bandHint = bands ? ` (${bands})` : "";
  return `${ind.name} (${ind.weightPercent}%): ${how}${bandHint} · ${src.label}`;
}

/**
 * Rumus penilaian per fungsi KPI — dipakai di view Penilaian & Skor.
 */
export function buildFunctionScoreFormula(input: {
  fn: KpiFunction;
  indicators: KpiScoreIndicator[];
  source:
    | "tiket"
    | "tiket_tim"
    | "indikator"
    | "manual"
    | "absensi"
    | "kegiatan";
  groups?: MajuGroup[];
}): { summary: string; lines: string[] } {
  const { fn, indicators, source, groups } = input;
  const activeInds = indicators
    .filter((i) => i.active && i.kpiFunctionId === fn.id)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const group = majuGroup(fn.groupCode, groups);
  const contrib = `Kontribusi ke total = porsi bobot fungsi di dalam grup ${group.code} — ${group.name}, lalu × bobot grup ${group.weightPercent}%`;

  if ((source as string) === "manual") {
    return {
      summary: "Nilai diisi manual 0–100, lalu × bobot fungsi.",
      lines: [
        "Skor fungsi = input penilaian manual (0–100)",
        contrib,
      ],
    };
  }

  if (isDisciplineFn(fn.name) || source === "absensi") {
    return {
      summary:
        "Empat komponen sama rata: kehadiran, keterlambatan, laporan harian, dan pelanggaran.",
      lines: [
        "Skor fungsi = (kehadiran + keterlambatan + laporan harian + pelanggaran) ÷ 4",
        "Kehadiran (25%): (hari hadir ÷ hari kerja) × 100. 100% = skor 100",
        `Keterlambatan (25%): target 0 kali. ${LATENESS_SCALE_LABEL}`,
        `Laporan kerja harian (25%): Lapor WhatsApp, satu laporan per tanggal periode 21–20 kecuali hari libur. Target 100%. ${DAILY_REPORT_SCALE_LABEL}`,
        `Pelanggaran aturan (25%): diisi di Master Absensi. ${VIOLATION_SCALE_LABEL}`,
        contrib,
      ],
    };
  }

  if (
    activeInds.length > 0 &&
    activeInds.every((ind) => ind.metricType === "ratio")
  ) {
    return {
      summary:
        "Skor indikator = realisasi ÷ target × 100 (maksimal 100). Skor fungsi = rata-rata indikator yang sudah ada nilainya.",
      lines: [
        "Indikator tanpa realisasi, atau tanpa target angka, tidak dihitung.",
        "Skor fungsi = rata-rata skor indikator terisi. Bobot antar indikator tidak dipakai.",
        ...activeInds.map(indicatorFormulaLine),
        contrib,
      ],
    };
  }

  if (source === "kegiatan" || activeInds.length === 0) {
    return {
      summary: `Dari kegiatan tertaut: ${ACTIVITY_SCORE_SCALE_LABEL}.`,
      lines: [
        "Skor fungsi = rata-rata nilai kegiatan yang dilink ke fungsi",
        `${ACTIVITY_SCORE_SCALE_LABEL} (PIC admin tidak dihitung)`,
        "Selesai lewat target dihitung jika Target selesai terisi dan tanggal selesai aktual melewati target",
        contrib,
      ],
    };
  }

  // tiket / indikator
  const lines = [
    "Skor fungsi = Σ (skor indikator × bobot) ÷ Σ bobot indikator yang terisi",
    ...activeInds.map(indicatorFormulaLine),
    contrib,
  ];

  const summary =
    source === "tiket_tim"
      ? "Otomatis dari tiket tim (anak buah) — SLA, response, satisfaction, repeat."
      : source === "tiket"
        ? "Otomatis dari tiket (SLA, response, satisfaction, repeat) + indikator lain."
        : "Dari capaian indikator Aturan Skor KPI (otomatis/manual per indikator).";

  return { summary, lines };
}
