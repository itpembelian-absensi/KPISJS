import { notFound } from "next/navigation";
import { EntityForm } from "@/components/master/EntityForm";
import { getEntity } from "@/lib/entity-ops";
import { requireMasterAccess } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function EditEntityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireMasterAccess();
  const { id } = await params;
  const entity = getEntity(id);
  if (!entity) notFound();

  return (
    <div className="space-y-5">
      <div>
        <p
          className="text-sm text-brand"
          style={{ fontFamily: "var(--font-accent), serif" }}
        >
          Master data
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Edit entity
        </h1>
        <p className="mt-2 text-sm text-ink-muted">{entity.name}</p>
      </div>
      <EntityForm initial={entity} nextOrder={entity.sortOrder} />
    </div>
  );
}
