import { DAILY_REPORT_SCALE_LABEL } from "./discipline-score";
import type { KpiScoreIndicatorConfig } from "./types";

/** Kode indikator laporan kerja di Unjuk Kerja / Hasil Kerja Utama. */
export const WORK_REPORT_CODE = "U-LAPORAN";

export const WORK_REPORT_NAME = "Laporan kerja";

export function isWorkReportIndicator(indicator: {
  config?: KpiScoreIndicatorConfig;
}): boolean {
  return indicator.config?.code === WORK_REPORT_CODE;
}

export function workReportIndicatorConfig(): KpiScoreIndicatorConfig {
  return {
    code: WORK_REPORT_CODE,
    dataSource: "wa_report",
    unit: "%",
    defaultTarget: 100,
    direction: "higher",
    notes: `Dari Lapor WhatsApp. Skor sama dengan Laporan Kerja Harian di kedisiplinan, lalu ikut dihitung di Unjuk Kerja. Kedisiplinan tetap terpisah. ${DAILY_REPORT_SCALE_LABEL}.`,
  };
}
