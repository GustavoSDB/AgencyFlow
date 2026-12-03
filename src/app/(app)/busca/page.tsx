import Link from "next/link";
import { Search } from "lucide-react";
import { requireContext } from "@/lib/auth/context";
import { param, type SearchParams } from "@/lib/page";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PageHeader } from "@/components/ui/data";
import { Card, CardContent, CardHeader, EmptyState } from "@/components/ui/primitives";

export const metadata = { title: "Busca" };

interface Hit {
  href: string;
  title: string;
  subtitle?: string;
}

/** Escapa curingas do LIKE e caracteres especiais do filtro do PostgREST. */
function likeTerm(q: string) {
  return `%${q.replace(/[\%_]/g, (c) => `\${c}`).replace(/[,()"]/g, " ")}%`;
}

export default async function SearchPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const q = (param(sp, "q") ?? "").trim().slice(0, 80);
  const groups: Array<{ label: string; hits: Hit[] }> = [];

  if (q.length >= 2) {
    const t = likeTerm(q);
    const digits = q.replace(/\D/g, "");
    const org = ctx.org.id;
    const sb = ctx.supabase;
    const tasks: Array<Promise<void>> = [];
    const add = (label: string, hits: Hit[]) => hits.length && groups.push({ label, hits });

    if (ctx.perms.has("clients.view")) {
      tasks.push(
        (async () => {
          const filters = [`company_name.ilike.${t}`, `contact_name.ilike.${t}`, `email.ilike.${t}`];
          if (digits.length >= 4) filters.push(`document.ilike.%${digits}%`);
          const { data } = await sb.from("clients").select("id, company_name, contact_name, status").eq("org_id", org).or(filters.join(",")).limit(15);
          add("Clientes", (data ?? []).map((c) => ({ href: `/clientes/${c.id}`, title: c.company_name, subtitle: c.contact_name ?? undefined })));
        })(),
      );
    }
    if (ctx.perms.has("contracts.view")) {
      tasks.push(
        (async () => {
          const { data } = await sb.from("contracts").select("id, title, start_date, status").eq("org_id", org).ilike("title", t).limit(15);
          add("Contratos", (data ?? []).map((c) => ({ href: `/contratos/${c.id}`, title: c.title, subtitle: `Início em ${formatDateBR(c.start_date)}` })));
        })(),
      );
    }
    if (ctx.perms.has("people.view")) {
      tasks.push(
        (async () => {
          const { data } = await sb.from("people").select("id, full_name, role_title").eq("org_id", org).or(`full_name.ilike.${t},role_title.ilike.${t},email.ilike.${t}`).limit(15);
          add("Pessoas", (data ?? []).map((p) => ({ href: `/pessoas/${p.id}`, title: p.full_name, subtitle: p.role_title ?? undefined })));
        })(),
      );
    }
    if (ctx.perms.has("equipment.view")) {
      tasks.push(
        (async () => {
          const { data } = await sb.from("equipment").select("id, asset_code, name, serial_number").eq("org_id", org).or(`name.ilike.${t},asset_code.ilike.${t},serial_number.ilike.${t}`).limit(15);
          add("Equipamentos", (data ?? []).map((e) => ({ href: `/equipamentos/${e.id}`, title: `${e.asset_code} · ${e.name}`, subtitle: e.serial_number ? `Série ${e.serial_number}` : undefined })));
        })(),
      );
    }
    if (ctx.perms.has("subscriptions.view")) {
      tasks.push(
        (async () => {
          const { data } = await sb.from("subscriptions").select("id, name, vendor, category").eq("org_id", org).or(`name.ilike.${t},vendor.ilike.${t}`).limit(15);
          add("Ferramentas e assinaturas", (data ?? []).map((s) => ({ href: `/ferramentas`, title: s.name, subtitle: [s.vendor, s.category].filter(Boolean).join(" · ") })));
        })(),
      );
    }
    if (ctx.perms.has("finance.view")) {
      tasks.push(
        (async () => {
          const { data } = await sb
            .from("transactions")
            .select("id, description, supplier, amount_cents, due_date, direction")
            .eq("org_id", org)
            .or(`description.ilike.${t},supplier.ilike.${t}`)
            .order("due_date", { ascending: false })
            .limit(20);
          add(
            "Lançamentos",
            (data ?? []).map((x) => ({
              href: `/financeiro?aba=${x.direction === "in" ? "receber" : "pagar"}&q=${encodeURIComponent(x.description)}`,
              title: x.description,
              subtitle: `${x.direction === "in" ? "A receber" : "A pagar"} · ${formatBRL(x.amount_cents)} · vence ${formatDateBR(x.due_date)}${x.supplier ? ` · ${x.supplier}` : ""}`,
            })),
          );
        })(),
      );
    }
    await Promise.all(tasks);
  }

  const order = ["Clientes", "Contratos", "Pessoas", "Lançamentos", "Equipamentos", "Ferramentas e assinaturas"];
  groups.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Busca" description={q ? `Resultados para “${q}”` : "Busque clientes, contratos, pessoas, lançamentos, equipamentos e ferramentas."} />
      <form action="/busca" className="mb-6 flex gap-2">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            name="q"
            defaultValue={q}
            autoFocus
            placeholder="Digite ao menos 2 caracteres"
            className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          />
        </label>
      </form>
      {q.length >= 2 && !groups.length && (
        <Card>
          <EmptyState icon={<Search className="size-6" />} title="Nada encontrado" description="Tente outro termo. A busca considera apenas os módulos que você tem permissão para ver." />
        </Card>
      )}
      <div className="grid gap-4">
        {groups.map((g) => (
          <Card key={g.label}>
            <CardHeader title={g.label} description={`${g.hits.length} resultado(s)`} />
            <CardContent>
              <ul className="divide-y">
                {g.hits.map((h, i) => (
                  <li key={h.href + i}>
                    <Link href={h.href} className="block rounded-md px-2 py-2 hover:bg-muted">
                      <span className="text-sm font-medium">{h.title}</span>
                      {h.subtitle && <span className="block text-xs text-muted-foreground">{h.subtitle}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
