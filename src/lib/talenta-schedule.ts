import { getDb } from "./db";

/** Jadwal kerja per departemen. Batas toleransi masih dihitung tepat waktu. */
export type TalentaSchedule = {
  startMinutes: number;
  graceMinutes: number;
  endMinutes: number;
  /** Lembur mulai dihitung setelah lewat semenit ini dari jam pulang. */
  overtimeAfterMinutes: number;
};

export type DepartmentWorkSchedule = {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  startTime: string;
  toleranceTime: string;
  endTime: string;
  overtimeAfterMinutes: number;
};

const STANDARD: TalentaSchedule = {
  startMinutes: 8 * 60 + 30,
  graceMinutes: 15,
  endMinutes: 17 * 60,
  overtimeAfterMinutes: 60,
};

const WAREHOUSE: TalentaSchedule = {
  startMinutes: 7 * 60,
  graceMinutes: 10,
  endMinutes: 16 * 60,
  overtimeAfterMinutes: 60,
};

const EARLY_LEAVE_GRACE_MINUTES = 15;

export function defaultTalentaSchedule(code: string, name = ""): TalentaSchedule {
  const label = `${code} ${name}`.toLowerCase();
  if (code.trim().toUpperCase() === "WH" || /warehouse|gudang/.test(label)) {
    return WAREHOUSE;
  }
  return STANDARD;
}

export function formatClockMinutes(minutes: number): string {
  const safe = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function parseClockMinutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function scheduleFromTimes(
  startTime: string,
  toleranceTime: string,
  endTime: string,
  overtimeAfterMinutes: number,
): TalentaSchedule | { error: string } {
  const startMinutes = parseClockMinutes(startTime);
  const toleranceMinutes = parseClockMinutes(toleranceTime);
  const endMinutes = parseClockMinutes(endTime);
  if (startMinutes == null || toleranceMinutes == null || endMinutes == null) {
    return { error: "Jam harus diisi dengan format HH:MM." };
  }
  if (toleranceMinutes < startMinutes) {
    return { error: "Batas toleransi tidak boleh lebih awal dari jam masuk." };
  }
  if (endMinutes <= startMinutes) {
    return { error: "Jam pulang harus setelah jam masuk." };
  }
  if (
    !Number.isInteger(overtimeAfterMinutes) ||
    overtimeAfterMinutes < 0 ||
    overtimeAfterMinutes > 24 * 60
  ) {
    return { error: "Ketentuan lembur diisi dalam menit, dari 0 sampai 1440." };
  }
  return {
    startMinutes,
    graceMinutes: toleranceMinutes - startMinutes,
    endMinutes,
    overtimeAfterMinutes,
  };
}

export function ensureDepartmentWorkSchedules() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS department_work_schedules (
      department_id TEXT PRIMARY KEY,
      start_time TEXT NOT NULL,
      tolerance_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      overtime_after_minutes INTEGER NOT NULL DEFAULT 60,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );
  `);
  const scheduleCols = db
    .prepare("PRAGMA table_info(department_work_schedules)")
    .all() as Array<{ name: string }>;
  if (!scheduleCols.some((column) => column.name === "overtime_after_minutes")) {
    db.exec(
      "ALTER TABLE department_work_schedules ADD COLUMN overtime_after_minutes INTEGER NOT NULL DEFAULT 60",
    );
  }
  const departments = db
    .prepare("SELECT id, code, name FROM departments WHERE active = 1")
    .all() as Array<{ id: string; code: string; name: string }>;
  const insert = db.prepare(
    `INSERT INTO department_work_schedules
      (department_id, start_time, tolerance_time, end_time, overtime_after_minutes, updated_at)
     SELECT ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM department_work_schedules WHERE department_id = ?
     )`,
  );
  const now = new Date().toISOString();
  for (const department of departments) {
    const schedule = defaultTalentaSchedule(department.code, department.name);
    insert.run(
      department.id,
      formatClockMinutes(schedule.startMinutes),
      formatClockMinutes(schedule.startMinutes + schedule.graceMinutes),
      formatClockMinutes(schedule.endMinutes),
      schedule.overtimeAfterMinutes,
      now,
      department.id,
    );
  }
}

export function listDepartmentWorkSchedules(): DepartmentWorkSchedule[] {
  ensureDepartmentWorkSchedules();
  return (
    getDb()
      .prepare(
        `SELECT d.id AS department_id, d.code, d.name,
                s.start_time, s.tolerance_time, s.end_time, s.overtime_after_minutes
         FROM departments d
         INNER JOIN department_work_schedules s ON s.department_id = d.id
         WHERE d.active = 1
         ORDER BY d.name`,
      )
      .all() as Array<{
      department_id: string;
      code: string;
      name: string;
      start_time: string;
      tolerance_time: string;
      end_time: string;
      overtime_after_minutes: number;
    }>
  ).map((row) => ({
    departmentId: row.department_id,
    departmentCode: row.code,
    departmentName: row.name,
    startTime: row.start_time,
    toleranceTime: row.tolerance_time,
    endTime: row.end_time,
    overtimeAfterMinutes: Number.isInteger(Number(row.overtime_after_minutes))
      ? Number(row.overtime_after_minutes)
      : 60,
  }));
}

export function workScheduleMap(): Map<string, TalentaSchedule> {
  const map = new Map<string, TalentaSchedule>();
  for (const row of listDepartmentWorkSchedules()) {
    const parsed = scheduleFromTimes(
      row.startTime,
      row.toleranceTime,
      row.endTime,
      row.overtimeAfterMinutes,
    );
    if (!("error" in parsed)) map.set(row.departmentId, parsed);
  }
  return map;
}

export function saveDepartmentWorkSchedules(
  items: Array<{
    departmentId: string;
    startTime: string;
    toleranceTime: string;
    endTime: string;
    overtimeAfterMinutes: number;
  }>,
): { ok: true } | { error: string } {
  ensureDepartmentWorkSchedules();
  const db = getDb();
  const known = new Set(
    (
      db.prepare("SELECT id FROM departments WHERE active = 1").all() as Array<{
        id: string;
      }>
    ).map((row) => row.id),
  );
  const parsed: Array<{
    departmentId: string;
    startTime: string;
    toleranceTime: string;
    endTime: string;
    overtimeAfterMinutes: number;
  }> = [];
  for (const item of items) {
    if (!known.has(item.departmentId)) {
      return { error: "Departemen tidak ditemukan." };
    }
    const schedule = scheduleFromTimes(
      item.startTime,
      item.toleranceTime,
      item.endTime,
      item.overtimeAfterMinutes,
    );
    if ("error" in schedule) return schedule;
    parsed.push({
      departmentId: item.departmentId,
      startTime: formatClockMinutes(schedule.startMinutes),
      toleranceTime: formatClockMinutes(
        schedule.startMinutes + schedule.graceMinutes,
      ),
      endTime: formatClockMinutes(schedule.endMinutes),
      overtimeAfterMinutes: schedule.overtimeAfterMinutes,
    });
  }
  const now = new Date().toISOString();
  const update = db.prepare(
    `INSERT INTO department_work_schedules
      (department_id, start_time, tolerance_time, end_time, overtime_after_minutes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(department_id) DO UPDATE SET
       start_time = excluded.start_time,
       tolerance_time = excluded.tolerance_time,
       end_time = excluded.end_time,
       overtime_after_minutes = excluded.overtime_after_minutes,
       updated_at = excluded.updated_at`,
  );
  const write = db.transaction(() => {
    for (const item of parsed) {
      update.run(
        item.departmentId,
        item.startTime,
        item.toleranceTime,
        item.endTime,
        item.overtimeAfterMinutes,
        now,
      );
    }
  });
  write();
  return { ok: true };
}

export function clockToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  if (minutes === 0) return null;
  return minutes;
}

export function measureTalentaClocks(input: {
  status: string;
  clockIn: string | null;
  clockOut: string | null;
  sheetOvertimeMinutes: number | null;
  schedule: TalentaSchedule;
}): {
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
} {
  const schedule = input.schedule;
  const clockIn = clockToMinutes(input.clockIn);
  const clockOut = clockToMinutes(input.clockOut);
  let lateMinutes = 0;
  let earlyLeaveMinutes = 0;

  if (input.status === "present" && clockIn != null) {
    const afterStart = clockIn - schedule.startMinutes;
    if (afterStart > schedule.graceMinutes) lateMinutes = afterStart;
  }

  if (input.status === "present" && clockOut != null) {
    const beforeEnd = schedule.endMinutes - clockOut;
    if (beforeEnd > EARLY_LEAVE_GRACE_MINUTES) earlyLeaveMinutes = beforeEnd;
  }

  let overtimeMinutes = 0;
  if (input.status === "present" && clockOut != null) {
    const afterRule = clockOut - schedule.endMinutes - schedule.overtimeAfterMinutes;
    if (afterRule > 0) overtimeMinutes = afterRule;
  }

  return {
    lateMinutes,
    earlyLeaveMinutes,
    overtimeMinutes: Math.max(0, overtimeMinutes ?? 0),
  };
}
