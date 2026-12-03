"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Badge, Button, Card, Select } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data";
import { ClientDialog } from "@/components/clients/client-form";
import { CLIENT_STATUS } from "@/lib/labels";
import { formatBRL, formatPct } from "@/lib/money";
import type { Client } from "@/lib/types";

export interface ClientListRow {
  client: Client;
  mrr: number;
  contracts: number;
  open: number;
  overdue: number;
  revenue12m: number;
  share: number;
  manager: string | null;
}

export function ClientsView({ rows, canEdit, showFinance, people }: { rows: ClientListRow[]; canEdit: boolean; showFinance: boolean; people: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [creating, setCreating] = React.useState(false);
  const [status, setStatus] = React.useState("active");
  const segments = React.useMemo(() => [...new Set(rows.map((r) => r.client.segment).filter(Boolean) as string[])].sort(), [rows]);
  const visible = rows.filter((r) => !status || r.client.status === status);

  const columns: Column<ClientListRow>[] = [
    {
      key: "name",
      header: "Cliente",
      cell: (r) => (
        <div>
          <p className="font-medium">{r.client.company_name}</p>
          <p className="text-xs text-muted-foreground">{[r.client.contact_name, r.client.segment].filter(Boolean).join(" · ") || "—"}</p>
        </div>
      ),
      sortValue: (r) => r.client.company_name.toLowerCase(),
      searchValue: (r) => `${r.client.company_name} ${r.client.contact_name ?? ""} ${r.client.segment ?? ""} ${r.client.document ?? ""} ${r.client.email ?? ""}`,
    },
    {
      key: "status",
      header: "Situação",
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={CLIENT_STATUS[r.client.status].tone}>{CLIENT_STATUS[r.client.status].label}</Badge>
          {r.client.billing_paused && <Badge tone="warning">Cobrança suspensa</Badge>}
          {r.client.negotiation_status !== "none" && <Badge tone="info">{r.client.negotiation_status === "disputed" ? "Contestação" : "Negociando"}</Badge>}
        </div>
      ),
      sortValue: (r) => r.client.status,
    },
    { key: "manager", header: "Responsável", cell: (r) => r.manager ?? "—", sortValue: (r) => r.manager ?? "" },
    { key: "contracts", header: "Contratos", align: "right", cell: (r) => r.contracts, sortValue: (r) => r.contracts },
    ...(showFinance
      ? ([
          { key: "mrr", header: "Mensalidade", align: "right", cell: (r) => (r.mrr ? formatBRL(r.mrr) : "—"), sortValue: (r) => r.mrr },
          { key: "share", header: "% faturamento (12m)", align: "right", cell: (r) => (r.share ? formatPct(r.share) : "—"), sortValue: (r) => r.share },
          {
            key: "overdue",
            header: "Em atraso",
            align: "right",
            cell: (r) => (r.overdue ? <span className="font-medium text-danger">{formatBRL(r.overdue)}</span> : <span className="text-muted-foreground">—</span>),
            sortValue: (r) => r.overdue,
          },
        ] as Column<ClientListRow>[])
      : []),
  ];

  return (
    <Card>
      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(r) => r.client.id}
        onRowClick={(r) => router.push(`/clientes/${r.client.id}`)}
        searchPlaceholder="Buscar por nome, contato, CNPJ, segmento..."
        initialSort={{ key: "name", dir: "asc" }}
        toolbar={
          <>
            <Select
              aria-label="Situação"
              className="w-44"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              placeholder="Todas as situações"
              options={Object.entries(CLIENT_STATUS).map(([value, s]) => ({ value, label: s.label }))}
            />
            {canEdit && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> Novo cliente
              </Button>
            )}
          </>
        }
      />
      <ClientDialog open={creating} onClose={() => setCreating(false)} editing={null} people={people} segments={segments} />
    </Card>
  );
}
