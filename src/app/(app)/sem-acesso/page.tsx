import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { requireContext } from "@/lib/auth/context";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { param, type SearchParams } from "@/lib/page";
import { Card, EmptyState } from "@/components/ui/primitives";

export const metadata = { title: "Acesso restrito" };

export default async function NoAccessPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const perm = PERMISSIONS.find((p) => p.key === param(sp, "perm"));
  const home = ctx.perms.has("dashboard.view") ? "/" : "/minha-area";
  return (
    <div className="mx-auto max-w-xl pt-10">
      <Card>
        <EmptyState
          icon={<ShieldAlert className="size-6" />}
          title="Você não tem acesso a esta área"
          description={`${perm ? `Permissão necessária: “${perm.label}”. ` : ""}Se precisar deste acesso, peça a um proprietário da organização.`}
          action={
            <Link href={home} className="inline-flex h-9 items-center rounded-lg bg-brand px-4 text-sm font-medium text-white hover:opacity-90">
              Voltar ao início
            </Link>
          }
        />
      </Card>
    </div>
  );
}
