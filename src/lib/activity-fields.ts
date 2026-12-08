export const ACTIVITY_FIELD_OPTIONS = [
  { key: "kpiFunction", label: "Fungsi KPI" },
  { key: "project", label: "Project terkait" },
  { key: "description", label: "Detail kegiatan" },
  { key: "status", label: "Status" },
  { key: "date", label: "Tanggal" },
  { key: "photos", label: "Foto kegiatan" },
  { key: "documents", label: "Dokumen kegiatan" },
  { key: "pic", label: "PIC" },
] as const;

export type ActivityFieldKey = (typeof ACTIVITY_FIELD_OPTIONS)[number]["key"];

const FIELD_KEYS = new Set<string>(ACTIVITY_FIELD_OPTIONS.map((field) => field.key));

export const ACTIVITY_FIELD_PRESETS: Array<{
  id: string;
  label: string;
  fields: ActivityFieldKey[];
}> = [
  {
    id: "semua",
    label: "Semua",
    fields: ACTIVITY_FIELD_OPTIONS.map((field) => field.key),
  },
  {
    id: "it",
    label: "IT",
    fields: ["description", "status", "date", "photos", "documents", "pic"],
  },
  {
    id: "marketing",
    label: "Marketing",
    fields: ["description", "status", "date", "pic"],
  },
];

export function normalizeActivityFields(value: unknown): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  const fields: string[] = [];
  for (const item of value) {
    const key = String(item);
    if (FIELD_KEYS.has(key) && !fields.includes(key)) fields.push(key);
  }
  return fields;
}

export function parseActivityFields(raw: string | null | undefined): string[] | null {
  if (raw == null || raw.trim() === "") return null;
  try {
    return normalizeActivityFields(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function suggestedActivityFields(department: {
  code?: string;
  name?: string;
}): ActivityFieldKey[] {
  const text = `${department.code ?? ""} ${department.name ?? ""}`.toLowerCase();
  if (
    /(^|[^a-z])it([^a-z]|$)/.test(text) ||
    text.includes("information technology") ||
    text.includes("teknologi informasi")
  ) {
    return ACTIVITY_FIELD_PRESETS.find((preset) => preset.id === "it")!.fields;
  }
  if (/market|sales|penjualan|lapangan/.test(text)) {
    return ACTIVITY_FIELD_PRESETS.find((preset) => preset.id === "marketing")!.fields;
  }
  return ACTIVITY_FIELD_PRESETS.find((preset) => preset.id === "semua")!.fields;
}

export function effectiveActivityFields(
  department: { code?: string; name?: string; activityFields?: string[] | null } | null | undefined,
): ActivityFieldKey[] {
  const all = ACTIVITY_FIELD_OPTIONS.map((field) => field.key);
  if (!department) return all;
  if (department.activityFields != null) {
    return all.filter((key) => department.activityFields?.includes(key));
  }
  return suggestedActivityFields(department);
}

/** null dan belum diatur = saran menurut departemen. Judul kegiatan selalu ada. */
export function hasActivityField(
  department: { code?: string; name?: string; activityFields?: string[] | null } | null | undefined,
  key: ActivityFieldKey,
): boolean {
  return effectiveActivityFields(department).includes(key);
}
