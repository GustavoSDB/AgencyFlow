"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Badge, Button, Card, Select } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data";
import { ContractDialog } from "@/components/contracts/contract-form";
import { CONTRACT_STATUS } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import { formatDateBR } from "@/lib/dates";
import type { Contract } from "@/lib/types";

interface Row {
  contract: Contract;
  clientName: string;
  endingSoon: boolean;
  adjustmentDue: boolean;
}

export function ContractsView(props: {
  rows: Row[];
  canEdit: boolean;
  showValues: boolean;
  clients: Array<{ id: string; name: string; due_day: number | null; payment_method: string | null }>;
  categories: Array<{ id: string; name: string }>;
  accounts: Array<{ id: string; name: string }>;
  openNew: boolean;
  defaultClientId?: string;
  today: string;
}) {
  const router = useRouter();
  const [creating, setCreating] = React.useState(props.openNew && props.canEdit);
  const [status, setStatus] = React.useState("active");
  const visible = props.rows.filter((r) => !status || r.contract.status === status);
  const columns: Column<Row>[] = [
    {
      key: "title",
      header: "Contrato",
      cell: (r) => (
        <div>
          <p className="font-medium">{r.contract.title}</p>
          <p className="text-xs text-muted-foreground">{r.clientName}</p>
        </div>
      ),
      sortValue: (r) => r.clientName.toLowerCase(),
      searchValue: (r) => `${r.contract.title} ${r.clientName} ${r.contract.services.join(" ")}`,
    },
    { key: "type", header: "Tipo", cell: (r) => (r.contract.type === "recurring" ? "Recorrente" : `Pontual (${r.contract.installments}x)`) },
    {
      key: "status",
      header: "Situação",
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={CONTRACT_STATUS[r.contract.status].tone}>{CONTRACT_STATUS[r.contract.status].label}</Badge>
          {r.endingSoon && <Badge tone="warning">Vence em breve</Badge>}
          {r.adjustmentDue && <Badge tone="info">Reajuste</Badge>}
        </div>
      ),
      sortValue: (r) => r.contract.status,
    },
    {
      key: "period",
      header: "Vigência",
      cell: (r) => `${formatDateBR(r.contract.start_date)} a ${r.contract.end_date ? formatDateBR(r.contract.end_date) : "indeterminado"}`,
      sortValue: (r) => r.contract.end_date ?? "9999",
    },
    ...(props.showValues
      ? [{ key: "amount", header: "Valor", align: "right" as const, cell: (r: Row) => formatBRL(r.contract.amount_cents), sortValue: (r: Row) => r.contract.amount_cents }]
      : []),
  ];
  return (
    <Card>
      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(r) => r.contract.id}
        onRowClick={(r) => router.push(`/contratos/${r.contract.id}`)}
        searchPlaceholder="Buscar por contrato, cliente, serviço..."
        toolbar={
          <>
            <Select
              aria-label="Situação"
              className="w-40"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              placeholder="Todas"
              options={Object.entries(CONTRACT_STATUS).map(([value, s]) => ({ value, label: s.label }))}
            />
            {props.canEdit && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> Novo contrato
              </Button>
            )}
          </>
        }
      />
      <ContractDialog
        open={creating}
        onClose={() => setCreating(false)}
        editing={null}
        clients={props.clients}
        categories={props.categories}
        accounts={props.accounts}
        defaultClientId={props.defaultClientId}
        today={props.today}
      />
    </Card>
  );
}
