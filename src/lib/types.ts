import type { MajuCode } from "./kpi-maju";

export type TicketPriority =
  | "critical"
  | "high"
  | "medium"
  | "low"
  | "day2"
  | "day4"
  | "week1"
  | "week2"
  | "week3"
  | "week4";
export type TicketStatus =
  | "open"
  | "in_progress"
  | "pending"
  | "resolved"
  | "closed";
export type TicketCategory =
  | "hardware"
  | "software"
  | "network"
  | "email"
  | "erp"
  | "access"
  | "printer"
  | "security"
  | "report"
  | "other";

/** Role login aplikasi (4 bagian) */
export type UserRole = "admin" | "manager" | "staff" | "it_staff" | "assessor" | "driver";

/** Tipe personel di master IT */
export type ItMemberType = "it_staff" | "it_manager";

export interface Department {
  id: string;
  code: string;
  name: string;
  description: string;
  active: boolean;
  /** null atau tidak diisi = semua field kegiatan tampil. Judul selalu ada. */
  activityFields?: string[] | null;
}

/** Kategori pilihan pada pengajuan asset IT. */
export interface MasterAssetCategory {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

/** Nama company / entity yang dipilih di form kegiatan. */
export interface MasterEntity {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

/** Nama sales yang bisa dipilih di pengajuan customer. */
export interface MasterSales {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

/** Pilihan jenis data pada pengajuan Perubahan Data Orlansoft. */
export interface MasterJenisData {
  id: string;
  name: string;
  /** Dua digit, dipakai di nomor perubahan. */
  code: string;
  sortOrder: number;
  active: boolean;
}

/** Fungsi penilaian KPI per departemen (bobot + fokus), dikelompokkan ke MAJU */
export interface KpiFunction {
  id: string;
  departmentId: string;
  name: string;
  weightPercent: number;
  /** Grup MAJU: M, A, J, atau U */
  groupCode: MajuCode;
  focus: string;
  sortOrder: number;
  active: boolean;
}

/**
 * Tipe cara hitung indikator skor KPI.
 * - scale_count: capaian angka vs target → skor dari tabel bands
 * - scale_percent: % terhadap target → skor dari bandsPercent
 * - weighted_leaf: nilai manual 0–100, lalu ditimbang di induk
 * - attendance: pakai modul absensi
 * - ratio: skor = realisasi ÷ target × 100, maksimal 100
 */
export type KpiScoreMetricType =
  | "scale_count"
  | "scale_percent"
  | "weighted_leaf"
  | "attendance"
  | "ratio";

/**
 * Sumber capaian indikator:
 * - manual: diisi manager di Penilaian & Skor
 * - attendance: otomatis dari absensi (sudah terhubung)
 * - ticket: otomatis dari modul tiket (SLA, response, satisfaction, non-repeat)
 * - activity: otomatis dari kegiatan tertaut fungsi (judul relevan, mis. backup/patch)
 * - project: dirancang otomatis (jika belum terhubung, masih bisa diisi manual)
 * - meeting: otomatis dari ketepatan jadwal PIC di notulen
 */
export type KpiScoreDataSource =
  | "manual"
  | "attendance"
  | "ticket"
  | "activity"
  | "project"
  | "wa_report"
  | "meeting";

export type KpiScoreBand = {
  /** Nilai minimum capaian (unit / persen / skor) */
  min: number;
  score: number;
  label?: string;
};

export type KpiScorePenalty = {
  code: string;
  label: string;
  points: number;
};

export type KpiScoreIndicatorConfig = {
  /** Target default (bisa dioverride per periode nanti) */
  defaultTarget?: number;
  /** Skala untuk scale_count: min capaian → skor */
  bands?: KpiScoreBand[];
  /** Skala untuk scale_percent: min % capaian → skor */
  bandsPercent?: KpiScoreBand[];
  penalties?: KpiScorePenalty[];
  notes?: string;
  /** Sumber capaian: manual vs otomatis dari modul */
  dataSource?: KpiScoreDataSource;
  /** Komponen fungsi Kedisiplinan (empat bagian sama rata) */
  disciplinePart?: "attendance" | "lateness" | "daily_report" | "violation";
  /** ratio: higher = makin besar makin baik. lower = batas maksimum. */
  direction?: "higher" | "lower";
  /** kejadian = 0/1/2/3+. batas = 100 bila di bawah target, selain itu target ÷ realisasi. */
  rule?: "ratio" | "kejadian" | "batas";
  /** Kode baris di lembar KPI, mis. M1 */
  code?: string;
  /** Satuan tampilan: %, skor, kejadian */
  unit?: string;
  /** Jabatan pemilik indikator ini saat disalin dari template */
  jabatanName?: string;
};

/** Indikator terukur di bawah fungsi KPI (aturan skor per dept) */
export interface KpiScoreIndicator {
  id: string;
  departmentId: string;
  kpiFunctionId: string;
  name: string;
  description: string;
  /** Bobot di dalam fungsi (jumlah anak satu fungsi idealnya 100) */
  weightPercent: number;
  metricType: KpiScoreMetricType;
  config: KpiScoreIndicatorConfig;
  sortOrder: number;
  active: boolean;
  /** Kosong = berlaku untuk semua jabatan di departemen */
  jabatanId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Indikator di dalam template (belum terikat dept/fungsi runtime) */
export type KpiScoreTemplateIndicator = {
  name: string;
  description: string;
  weightPercent: number;
  metricType: KpiScoreMetricType;
  config: KpiScoreIndicatorConfig;
  sortOrder: number;
};

/** Fungsi + indikator di dalam template skor */
export type KpiScoreTemplateFunction = {
  name: string;
  weightPercent: number;
  focus: string;
  sortOrder: number;
  /** Grup MAJU. Kosong = ditebak dari nama. */
  groupCode?: string;
  indicators: KpiScoreTemplateIndicator[];
};

/** Master template indikator skor KPI (bisa diterapkan ke dept mana pun) */
export interface KpiScoreTemplate {
  id: string;
  code: string;
  label: string;
  description: string;
  functions: KpiScoreTemplateFunction[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type KpiProjectStatus =
  | "planned"
  | "active"
  | "on_hold"
  | "done"
  | "cancelled";

export type KpiActivityStatus =
  | "planned"
  | "in_progress"
  | "done"
  | "cancelled";

/** Frekuensi / siklus kegiatan */
export type KpiActivityFrequency = "daily" | "weekly" | "monthly";

/** Project departemen yang menunjang fungsi KPI */
export interface KpiProject {
  id: string;
  code: string;
  departmentId: string;
  kpiFunctionId: string | null;
  /** Aturan skor KPI yang dipilih untuk project ini. */
  scoreIndicatorId: string | null;
  title: string;
  description: string;
  status: KpiProjectStatus;
  ownerStaffId: string | null;
  /** Karyawan departemen lain yang ikut project; KPI mereka juga dihitung. */
  collaboratorStaffIds: string[];
  startDate: string | null;
  endDate: string | null;
  /** Jam mulai HH:MM, khusus job list berwaktu. */
  startTime: string;
  /** Jam selesai HH:MM, khusus job list berwaktu. */
  endTime: string;
  priority: string;
  unit: string;
  /** Kategori pekerjaan untuk penilaian bobot. */
  workCategory: string;
  /** Tingkat kesulitan yang ditetapkan sebelum pekerjaan dimulai. */
  difficultyLevel: string;
  /** Tanggal selesai aktual. Target selesai memakai endDate. */
  completedDate: string;
  delayCause: string;
  qualityScore: number | null;
  progressPercent: number;
  createdAt: string;
  updatedAt: string;
}

/** File dokumen yang dilampirkan ke kegiatan */
export type KpiActivityDocument = {
  url: string;
  name: string;
};

export type DailyReportKind = "sales" | "marketing";

export type DailyReportVisit = {
  customer: string;
  area: string;
  jenis: string;
  visitNo: string;
  status: string;
  result: string;
  next: string;
};

export type DailyReportContact = {
  customer: string;
  area: string;
  channel: string;
  status: string;
  result: string;
  next: string;
};

export type DailyReportDeal = {
  customer: string;
  area: string;
  product: string;
  qty: string;
  omset: string;
};

export type DailyReportPlan = {
  time: string;
  place: string;
  purpose: string;
};

export type DailyReportFollowUp = {
  priority: string;
  reason: string;
};

export type DailyReportProspect = {
  name: string;
  source: string;
  plan: string;
};

/** Isian form Word laporan harian sales lapangan atau marketing. */
export type DailyReportDetail = {
  kind: DailyReportKind;
  nama: string;
  tanggal: string;
  areaHariIni: string;
  hariKe: string;
  wilayah: string;
  kota: string;
  channelUtama: string;
  hari: string;
  visitAktual: string;
  followUpAktual: string;
  quotationAktual: string;
  newJabodetabekAktual: string;
  newJabodetabekName: string;
  newLuarKotaAktual: string;
  newLuarKotaName: string;
  contactAktual: string;
  leadJabodetabekAktual: string;
  leadLuarKotaAktual: string;
  visits: DailyReportVisit[];
  contacts: DailyReportContact[];
  deals: DailyReportDeal[];
  plans: DailyReportPlan[];
  followUps: DailyReportFollowUp[];
  prospects: DailyReportProspect[];
  omsetTotal: string;
  omsetTarget: string;
  omsetKurangHari: string;
  omsetKurangBulan: string;
};

/** Kegiatan harian/mingguan/bulanan departemen */
export interface KpiActivity {
  id: string;
  departmentId: string;
  projectId: string | null;
  kpiFunctionId: string | null;
  /** Aturan skor KPI yang dihitung dari kegiatan ini. */
  scoreIndicatorId: string | null;
  title: string;
  description: string;
  status: KpiActivityStatus;
  /** Harian | Mingguan | Bulanan */
  frequency: KpiActivityFrequency;
  assigneeStaffId: string | null;
  /** Karyawan departemen lain yang ikut kegiatan; KPI mereka juga dihitung. */
  collaboratorStaffIds: string[];
  /**
   * Hanya untuk perhitungan skor: kegiatan dept lain yang dikerjakan
   * karyawan ini sebagai kolaborator.
   */
  collaborationScore?: boolean;
  activityDate: string | null;
  /** Jam mulai HH:MM, khusus job list berwaktu. */
  startTime: string;
  /** Jam selesai HH:MM, khusus job list berwaktu. */
  endTime: string;
  priority: string;
  unit: string;
  /** Kategori pekerjaan untuk penilaian bobot. */
  workCategory: string;
  /** Tingkat kesulitan yang ditetapkan sebelum pekerjaan dimulai. */
  difficultyLevel: string;
  /** Target selesai YYYY-MM-DD. */
  dueDate: string;
  /** Tanggal selesai aktual YYYY-MM-DD. */
  completedDate: string;
  delayCause: string;
  qualityScore: number | null;
  /** URL publik foto kegiatan, mis. /uploads/activities/... */
  photoUrls: string[];
  /** File dokumen kegiatan (PDF, Word, Excel, dll.) */
  documents: KpiActivityDocument[];
  /** Isian form laporan harian sales / marketing. */
  detail: DailyReportDetail | null;
  createdAt: string;
  updatedAt: string;
}

/** Bukti Lapor Pimpinan via WhatsApp */
export interface KpiWaReport {
  id: string;
  departmentId: string;
  userId: string;
  userName: string;
  username?: string;
  creatorRole?: string;
  creatorDepartmentId?: string | null;
  creatorStaffId?: string | null;
  activityId: string | null;
  projectId: string | null;
  title: string;
  leaderName: string;
  reportDate: string;
  notes: string;
  photoUrls: string[];
  status: "reported" | "acknowledged";
  createdAt: string;
  updatedAt: string;
}

export type MeetingItemStatus = "open" | "in_progress" | "done";

/** Notulen rapat mingguan */
export interface MeetingNote {
  id: string;
  /** Departemen pertama, atau "*" jika semua departemen. */
  departmentId: string;
  /** Satu atau lebih id departemen. "*" = semua departemen. */
  departmentIds: string[];
  departmentName: string;
  departmentCode: string;
  title: string;
  meetingDate: string;
  meetingTime: string;
  attendees: string;
  attendeeStaffIds: string[];
  externalAttendees: string;
  summary: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  items: MeetingItem[];
  /** Bahasan notulen lain yang dicatat lagi pada tanggal meeting ini. */
  linkedItems: MeetingItem[];
}

/** Satu kali bahasan dicatat pada tanggal meeting tertentu. */
export interface MeetingItemSession {
  id: string;
  meetingId: string;
  sessionDate: string;
  status: MeetingItemStatus;
  note: string;
  /** Tanggal disembunyikan karena dihapus dari riwayat pembahasan. */
  hidden?: boolean;
}

/** Bahasan / tindak lanjut di dalam notulen */
export interface MeetingItem {
  id: string;
  meetingId: string;
  topic: string;
  /** Uraian masalah yang dibahas */
  problemDetail: string;
  detail: string;
  /** Satu atau lebih id departemen. "*" = semua departemen. */
  departmentIds: string[];
  /** Penanggung jawab pertama, ikut ownerStaffIds. */
  ownerStaffId: string;
  ownerStaffIds: string[];
  ownerName: string;
  /** Tanggal awal pembahasan */
  startDate: string;
  /** Jadwal / Target selesai pekerjaan */
  dueDate: string;
  /** Project yang ditautkan. Kosong = bahasan tidak mengambil data project. */
  projectId: string;
  status: MeetingItemStatus;
  /** Tanggal-tanggal meeting yang sudah membahas bahasan ini. */
  sessions: MeetingItemSession[];
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Penilaian skor per fungsi KPI (periode) */
export interface KpiAssessment {
  id: string;
  departmentId: string;
  periodLabel: string;
  staffId: string | null;
  kpiFunctionId: string;
  score: number;
  targetScore: number;
  notes: string;
  assessedByName: string;
  createdAt: string;
  updatedAt: string;
}

/** Capaian indikator skor per staf & periode (Aturan Skor KPI) */
export interface KpiIndicatorActual {
  id: string;
  departmentId: string;
  staffId: string;
  periodLabel: string;
  indicatorId: string;
  /** Nilai capaian: jumlah, %, atau skor 0–100 tergantung metricType */
  actualValue: number | null;
  targetOverride: number | null;
  computedScore: number;
  notes: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type AttendanceStatus =
  | "present"
  | "absent"
  | "sick"
  | "leave"
  | "holiday"
  | "other";

/** Baris absensi harian (hasil impor Excel) */
export interface AttendanceRecord {
  id: string;
  staffId: string;
  workDate: string;
  clockIn: string | null;
  clockOut: string | null;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  status: AttendanceStatus;
  /** Kode asli dari Excel: IDT, I, CT, S, DLK, dan lain-lain. */
  absenceCode: string;
  sourceFile: string;
  importedAt: string;
}

/** Ringkasan kedisiplinan per staf per periode */
export interface AttendancePeriodSummary {
  id: string;
  staffId: string;
  periodLabel: string;
  workDays: number;
  presentDays: number;
  absentDays: number;
  lateCount: number;
  totalLateMinutes: number;
  totalOvertimeMinutes: number;
  disciplineScore: number;
  /** none | written | sp1 | sp2 */
  violationLevel: "none" | "written" | "sp1" | "sp2";
  notes: string;
  updatedAt: string;
}

/** Status perintah / tugas kerja non-support */
export type WorkOrderStatus =
  | "open"
  | "in_progress"
  | "pending"
  | "done"
  | "cancelled";

export type WorkOrderPriority = "high" | "medium" | "low";

export interface WorkOrderEvent {
  id: string;
  at: string;
  type:
    | "created"
    | "assigned"
    | "status_changed"
    | "comment"
    | "completed"
    | "cancelled";
  message: string;
  actorId?: string;
  actorName?: string;
}

/** Perintah kerja untuk fungsi KPI (project, innovation, security, dll) */
export interface WorkOrder {
  id: string;
  code: string;
  title: string;
  description: string;
  kpiFunctionId: string;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  requesterName: string;
  requesterStaffId: string | null;
  assigneeId: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  resultNotes: string | null;
  events: WorkOrderEvent[];
}

export interface JabatanRecord {
  id: string;
  name: string;
  /** Departemen tempat skor jabatan ini dihitung dan ditampilkan. */
  departmentId: string | null;
  departmentName: string;
  kelompok: string;
  /** "bobot" = bobot per indikator. "rata-rata" = rata-rata skor dalam fungsi. Kosong = belum diatur. */
  scoreMethod: "" | "bobot" | "rata-rata";
  indicatorCount: number;
  /** kpi = paket MAJU, aplikasi = hanya ada di staf, keduanya = paket dan sudah ada pemegang. */
  origin: "kpi" | "aplikasi" | "keduanya";
  sortOrder: number;
  active: boolean;
  staffCount: number;
  staff: Array<{
    id: string;
    name: string;
    active: boolean;
    departmentName: string;
  }>;
}

export interface StaffMember {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  phone: string;
  departmentId: string;
  position: string;
  jabatanId: string | null;
  jabatanName: string;
  active: boolean;
}

export interface ItMember {
  id: string;
  staffId: string;
  type: ItMemberType;
  active: boolean;
}

export interface UserAccount {
  id: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  staffId: string | null;
  active: boolean;
  /**
   * Allowlist href menu. `null` = ikuti default role.
   * Contoh: ["/", "/tickets", "/kpi/departments"]
   */
  allowedMenus: string[] | null;
  /**
   * Batasan departemen. `null` = ikuti role (staff = dept staf, lain = semua).
   * `["*"]` = semua departemen. Selain itu daftar id departemen.
   */
  departmentScope: string[] | null;
  /**
   * Staf dept lain yang boleh dinilai (untuk manager / penilai).
   * Departemen sendiri selalu boleh. `null`/`[]` = hanya dept sendiri.
   * Admin / IT Staf mengabaikan field ini (boleh semua).
   */
  assessmentStaffIds: string[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface Session {
  id: string;
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export type PasswordResetStatus = "pending" | "completed" | "rejected";

/** Permintaan reset password — hanya Admin/IT yang boleh menyelesaikan */
export interface PasswordResetRequest {
  id: string;
  userId: string;
  username: string;
  status: PasswordResetStatus;
  requestedAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

/** Handler tiket = anggota IT aktif (kompatibel dengan UI lama) */
export interface Agent {
  id: string;
  name: string;
  role: "IT Staff" | "IT Manager";
  email: string;
  active: boolean;
  staffId?: string;
}

export interface TicketEvent {
  id: string;
  at: string;
  type:
    | "created"
    | "assigned"
    | "status_changed"
    | "comment"
    | "resolved"
    | "reopened"
    | "rated";
  message: string;
  actorId?: string;
  actorName?: string;
}

export interface Ticket {
  id: string;
  code: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  requesterName: string;
  requesterDept: string;
  requesterStaffId: string | null;
  assigneeId: string | null;
  createdAt: string;
  updatedAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  satisfaction: number | null;
  isRepeat: boolean;
  relatedTicketId: string | null;
  rootCause: string | null;
  resolution: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  /** URL publik foto laporan saat buat tiket */
  photoUrls: string[];
  /** URL publik foto pekerjaan (IT) — terpisah dari foto laporan */
  workPhotoUrls: string[];
  events: TicketEvent[];
}

export interface AppData {
  departments: Department[];
  staff: StaffMember[];
  itTeam: ItMember[];
  users: UserAccount[];
  sessions: Session[];
  tickets: Ticket[];
  nextTicketNumber: number;
}

export interface SessionUser {
  id: string;
  username: string;
  role: UserRole;
  name: string;
  email: string;
  staffId: string | null;
  departmentId: string | null;
  departmentName: string | null;
  itMemberId: string | null;
  itType: ItMemberType | null;
  /** null = ikuti default role */
  allowedMenus: string[] | null;
  /** null = ikuti default role; ["*"] = semua */
  departmentScope: string[] | null;
  /** Staf dept lain yang boleh dinilai; dept sendiri selalu boleh */
  assessmentStaffIds: string[] | null;
}

export interface KpiSummary {
  totalTickets: number;
  openTickets: number;
  resolvedTickets: number;
  avgResolutionHours: number | null;
  slaCompliancePercent: number | null;
  repeatIssueRate: number | null;
  avgSatisfaction: number | null;
  byPriority: Record<
    TicketPriority,
    { total: number; withinSla: number; avgHours: number | null }
  >;
  byAgent: Array<{
    agentId: string;
    name: string;
    assigned: number;
    resolved: number;
    avgHours: number | null;
    withinSlaPercent: number | null;
  }>;
  queueAging: Array<{
    ticketId: string;
    code: string;
    title: string;
    priority: TicketPriority;
    hoursOpen: number;
    assigneeName: string | null;
    breached: boolean;
  }>;
}

export const ROLE_LABEL: Record<UserRole, string> = {
  admin: "Admin",
  manager: "Manager",
  staff: "Staf",
  it_staff: "IT Staf",
  assessor: "Penilai",
  driver: "Sopir",
};

export const USER_ROLES = Object.keys(ROLE_LABEL) as UserRole[];

export const IT_TYPE_LABEL: Record<ItMemberType, string> = {
  it_staff: "IT Staff",
  it_manager: "IT Manager",
};

/** Langkah prosedur (D. PROSEDUR PELAKSANAAN) — title = peran/aktor */
export interface SopStep {
  order: number;
  title: string;
  body: string;
}

/** Lampiran: link eksternal atau file yang diunggah (PDF/Word/Excel/dll) */
export interface SopAttachment {
  label: string;
  url: string;
  /** Nama file asli saat unggah */
  originalName?: string;
  mimeType?: string;
  kind?: "link" | "file";
}

/** Baris tabel disposisi / tanda tangan */
export interface SopDisposition {
  role: string;
  name: string;
  position: string;
}

/** SOP formal per departemen (header + A–D + disposisi) */
export interface SopDocument {
  id: string;
  /** Departemen pemilik SOP */
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  /** NOMOR DOCUMENT, contoh IT-SOP/2026/11/001 */
  code: string;
  title: string;
  divisionLabel: string;
  documentType: string;
  /** MULAI BERLAKU (teks tanggal) */
  effectiveDate: string;
  /** REVISI */
  revision: string;
  /** TANGGAL REVISI */
  revisionDate: string;
  /** A. TUJUAN */
  purpose: string;
  /** B. BAHAN DAN PERALATAN */
  materials: string;
  /** C. KUALIFIKASI PERSONEL */
  qualifications: string;
  /** D. PROSEDUR PELAKSANAAN */
  steps: SopStep[];
  /** E. NOTE */
  notes: string;
  dispositions: SopDisposition[];
  attachments: SopAttachment[];
  active: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export function sopDivisionLabelFromDepartment(name: string): string {
  const n = name.trim();
  if (!n) return "DIVISI";
  if (/^divisi\b/i.test(n)) return n.toUpperCase();
  return `DIVISI ${n.toUpperCase()}`;
}

export function defaultSopDispositions(deptName = ""): SopDisposition[] {
  const position = deptName.trim() || "Departemen";
  return [
    { role: "Dibuat Oleh", name: "", position },
    { role: "Diperiksa Oleh", name: "", position: "Manager" },
    { role: "Diperiksa Oleh", name: "", position: "Management Representative" },
    { role: "Disetujui Oleh", name: "", position: "Direktur" },
  ];
}

export const DEFAULT_SOP_DISPOSITIONS: SopDisposition[] =
  defaultSopDispositions("Departemen");

export interface CredentialItem {
  id: string;
  username: string;
  password?: string;
  description?: string;
}

export interface AppItem {
  id: string;
  name: string;
  description?: string;
  credentials: CredentialItem[];
}

export type AssetCategory = "Server" | "Aplikasi" | "Domain/Email" | "Lainnya";

export interface ItServer {
  id: string;
  category: AssetCategory;
  name: string;
  ipAddress: string;
  url: string; // Used for Application/Domain
  username: string; // legacy/primary
  password?: string; // legacy/primary
  hardwareSpec: string;
  os: string;
  location: string;
  notes: string;
  active: boolean;
  osCredentials: CredentialItem[];
  apps: AppItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ItServerLog {
  id: string;
  serverId: string;
  actionType: string;
  description: string;
  logDate: string;
  createdByName: string;
  createdByStaffId: string | null;
  createdAt: string;
}

/** Jenis formulir di menu Pengajuan */
export type PengajuanType =
  | "void"
  | "customer"
  | "customer_ubah"
  | "barang"
  | "perubahan"
  | "asset"
  | "akses";

export type PengajuanStatus = "submitted" | "approved" | "rejected" | "done";

export type PengajuanApprovalMode = "chain" | "fallback";

export type PengajuanApprovalStepStatus = "pending" | "approved" | "rejected";

export interface PengajuanApprovalPerson {
  userId: string;
  name: string;
}

export interface PengajuanApprovalStepView {
  id: string;
  order: number;
  label: string;
  status: PengajuanApprovalStepStatus;
  actorUserId: string;
  actorName: string;
  note: string;
  actedAt: string | null;
  assignees: PengajuanApprovalPerson[];
}

/** Progres approval satu pengajuan. `fallback` = satu tingkat Admin/Manager. */
export interface PengajuanApprovalProgress {
  mode: PengajuanApprovalMode;
  currentOrder: number | null;
  steps: PengajuanApprovalStepView[];
}

export interface ApprovalChainUserOption {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  active: boolean;
}

export interface ApprovalChainLevel {
  id: string;
  order: number;
  label: string;
  userIds: string[];
}

export interface Pengajuan {
  id: string;
  code: string;
  type: PengajuanType;
  title: string;
  status: PengajuanStatus;
  payload: Record<string, string>;
  photoUrls: string[];
  note: string;
  requesterName: string;
  requesterDept: string;
  requesterStaffId: string | null;
  departmentId: string;
  /** Aturan skor KPI yang dihitung dari pengajuan ini. */
  scoreIndicatorId: string | null;
  reviewerName: string;
  reviewerNote: string;
  reviewedAt: string | null;
  completedBy: string;
  completionNote: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  approval: PengajuanApprovalProgress;
}

/** Master customer yang lahir dari pengajuan penambahan. */
export interface MasterCustomer {
  id: string;
  code: string;
  name: string;
  customerType: string;
  phone: string;
  email: string;
  npwp: string;
  ktp: string;
  picName: string;
  salesName: string;
  bankAccount: string;
  bankName: string;
  address: string;
  creditLimit: string;
  termOfPayment: string;
  photoUrls: string[];
  note: string;
  lastChange: string;
  status: PengajuanStatus;
  submissionId: string;
  requesterName: string;
  createdAt: string;
  updatedAt: string;
}
