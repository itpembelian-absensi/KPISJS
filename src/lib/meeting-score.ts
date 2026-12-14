import { disciplinePeriodFromDate, disciplinePeriodRange } from "./discipline-period";
import { todayIsoJakarta } from "./discipline-score";
import type { KpiScoreIndicatorConfig } from "./types";

/** Kode indikator ketepatan jadwal notulen di fungsi Unjuk Kerja. */
export const MEETING_SCHEDULE_CODE = "U-NOTULEN";

export const MEETING_SCHEDULE_NAME = "Ketepatan jadwal notulen";

export const MEETING_SCHEDULE_NOTES =
  "Dari notulen, per PIC. Bahasan yang selesai pada atau sebelum jadwal dihitung tepat waktu. Bahasan yang melewati jadwal mengurangi nilai: tepat waktu ÷ bahasan yang sudah jatuh tempo × 100. Tidak melewati jadwal = 100%. Periode mengikuti tanggal jadwal (21–20).";

export function isMeetingScheduleIndicator(indicator: {
  config?: KpiScoreIndicatorConfig;
}): boolean {
  return (
    indicator.config?.code === MEETING_SCHEDULE_CODE ||
    indicator.config?.dataSource === "meeting"
  );
}

export function meetingScheduleIndicatorConfig(): KpiScoreIndicatorConfig {
  return {
    code: MEETING_SCHEDULE_CODE,
    dataSource: "meeting",
    unit: "%",
    defaultTarget: 100,
    direction: "higher",
    notes: MEETING_SCHEDULE_NOTES,
  };
}

export type MeetingScheduleItem = {
  dueDate: string;
  status: string;
  updatedAt: string;
  ownerStaffIds: string[];
  /** Tanggal selesai paling awal, bila status sudah selesai. */
  doneOn: string;
};

export type MeetingScheduleScore = {
  total: number;
  onTime: number;
  late: number;
  /** 0–100. Kosong bila belum ada bahasan yang jatuh tempo. */
  percent: number | null;
};

function isoDay(value: string): string {
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
}

/** Bahasan melewati jadwal bila jatuh tempo sudah lewat dan belum selesai pada atau sebelum tanggal itu. */
export function meetingItemMissedSchedule(
  item: MeetingScheduleItem,
  asOf: string,
): boolean {
  const due = isoDay(item.dueDate);
  if (!due || due >= asOf) return false;
  const done = isoDay(item.doneOn);
  if (!done) return item.status !== "done";
  return done > due;
}

export function meetingScheduleScore(
  items: MeetingScheduleItem[],
  staffId: string,
  periodLabel: string,
  today = todayIsoJakarta(),
): MeetingScheduleScore {
  if (!/^\d{4}-\d{2}$/.test(periodLabel)) {
    return { total: 0, onTime: 0, late: 0, percent: null };
  }
  const { start, end } = disciplinePeriodRange(periodLabel);
  const asOf = today < end ? today : end;
  let total = 0;
  let late = 0;
  for (const item of items) {
    if (!item.ownerStaffIds.includes(staffId)) continue;
    const due = isoDay(item.dueDate);
    if (!due || due < start || due > end) continue;
    if (due >= asOf) continue;
    total += 1;
    if (meetingItemMissedSchedule(item, asOf)) late += 1;
  }
  if (total === 0) return { total: 0, onTime: 0, late: 0, percent: null };
  const onTime = total - late;
  return {
    total,
    onTime,
    late,
    percent: Math.round((onTime / total) * 1000) / 10,
  };
}

export function meetingSchedulePeriods(items: MeetingScheduleItem[]): string[] {
  const periods = new Set<string>();
  for (const item of items) {
    const due = isoDay(item.dueDate);
    if (due) periods.add(disciplinePeriodFromDate(due));
  }
  return [...periods].sort();
}

