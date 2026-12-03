"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Badge, Card, Select } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data";
import { EMPLOYMENT_TYPES, PERSON_STATUS } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import type { Person } from "@/lib/types";

interface Row {
  person: Person;
  department: string | null;
  clients: number;
  cost: number | null;
}

export function PeopleTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [status, setStatus] = React.useState("current");
  const [type, setType] = React.useState("");
  const visible = rows.filter(
    (r) => (status === "current" ? r.person.status !== "terminated" : !status || r.person.status === status) && (!type || r.person.employment_type === type),
  );
  const showCost = rows.some((r) => r.cost !== null);
  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Nome",
      cell: (r) => (
        <div>
          <p className="font-medium">{r.person.full_name}</p>
          <p className="text-xs text-muted-foreground">{[r.person.role_title, r.department].filter(Boolean).join(" · ") || "—"}</p>
        </div>
      ),
      sortValue: (r) => r.person.full_name.toLowerCase(),
      searchValue: (r) => `${r.person.full_name} ${r.person.role_title ?? ""} ${r.department ?? ""} ${r.person.skills.join(" ")} ${r.person.email ?? ""}`,
    },
    { key: "type", header: "Vínculo", cell: (r) => EMPLOYMENT_TYPES[r.person.employment_type], sortValue: (r) => r.person.employment_type },
    { key: "status", header: "Situação", cell: (r) => <Badge tone={PERSON_STATUS[r.person.status].tone}>{PERSON_STATUS[r.person.status].label}</Badge>, sortValue: (r) => r.person.status },
    { key: "clients", header: "Clientes", align: "right", cell: (r) => r.clients, sortValue: (r) => r.clients },
    { key: "capacity", header: "Horas/semana", align: "right", cell: (r) => Number(r.person.weekly_capacity_hours), sortValue: (r) => Number(r.person.weekly_capacity_hours) },
    ...(showCost ? [{ key: "cost", header: "Custo mensal", align: "right" as const, cell: (r: Row) => (r.cost ? formatBRL(r.cost) : "—"), sortValue: (r: Row) => r.cost ?? 0 }] : []),
  ];
  return (
    <Card>
      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(r) => r.person.id}
        onRowClick={(r) => router.push(`/pessoas/${r.person.id}`)}
        searchPlaceholder="Buscar por nome, cargo, habilidade..."
        initialSort={{ key: "name", dir: "asc" }}
        toolbar={
          <>
            <Select aria-label="Vínculo" className="w-44" value={type} onChange={(e) => setType(e.target.value)} placeholder="Todos os vínculos" options={Object.entries(EMPLOYMENT_TYPES).map(([value, label]) => ({ value, label }))} />
            <Select
              aria-label="Situação"
              className="w-40"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[{ value: "current", label: "Atuais" }, { value: "", label: "Todos" }, ...Object.entries(PERSON_STATUS).map(([value, s]) => ({ value, label: s.label }))]}
            />
          </>
        }
      />
    </Card>
  );
}
