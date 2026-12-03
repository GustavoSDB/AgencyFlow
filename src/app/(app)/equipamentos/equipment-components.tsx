"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Plus } from "lucide-react";
import { Badge, Button, Card, Checkbox, Dialog, Field, Input, Notice, Select, Textarea } from "@/components/ui/primitives";
import { DataTable, MoneyInput, type Column } from "@/components/ui/data";
import { useAction } from "@/components/finance/transaction-dialogs";
import { disposeEquipment, loanEquipment, registerMaintenance, returnEquipment, saveEquipment } from "@/actions/equipment";
import { CONDITIONS, EQUIPMENT_CATEGORIES, EQUIPMENT_STATUS } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import { formatDateBR } from "@/lib/dates";
import type { Equipment, EquipmentLoan } from "@/lib/types";

type Opt = { id: string; name: string };

export function EquipmentDialog({
  open,
  onClose,
  editing,
  people,
  accounts,
  canFinance,
  nextCode,
  today,
}: {
  open: boolean;
  onClose: () => void;
  editing: Equipment | null;
  people: Opt[];
  accounts: Opt[];
  canFinance: boolean;
  nextCode: string;
  today: string;
}) {
  const router = useRouter();
  const { pending, exec } = useAction();
  const init = React.useCallback(
    () => ({
      asset_code: editing?.asset_code ?? nextCode,
      name: editing?.name ?? "",
      category: editing?.category ?? EQUIPMENT_CATEGORIES[0],
      brand: editing?.brand ?? "",
      model: editing?.model ?? "",
      serial_number: editing?.serial_number ?? "",
      acquired_at: editing?.acquired_at ?? today,
      acquisition_cents: editing?.acquisition_cents ?? (null as number | null),
      warranty_until: editing?.warranty_until ?? "",
      useful_life_months: editing?.useful_life_months ?? 60,
      residual_percent: Number(editing?.residual_percent ?? 10),
      condition: editing?.condition ?? ("new" as Equipment["condition"]),
      location: editing?.location ?? "",
      responsible_person_id: editing?.responsible_person_id ?? "",
      status: editing?.status ?? ("available" as Equipment["status"]),
      maintenance_interval_days: editing?.maintenance_interval_days ?? (null as number | null),
      next_maintenance_at: editing?.next_maintenance_at ?? "",
      notes: editing?.notes ?? "",
      registerPurchase: !editing && canFinance,
      supplier: "",
      due_date: today,
      installments: 1,
      account_id: accounts[0]?.id ?? "",
      paid: false,
    }),
    [editing, nextCode, today, canFinance, accounts],
  );
  const [f, setF] = React.useState(init);
  React.useEffect(() => {
    if (open) setF(init());
  }, [open, init]);
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Editar equipamento" : "Novo equipamento"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={pending}
            onClick={() =>
              exec(
                () =>
                  saveEquipment({
                    id: editing?.id ?? null,
                    asset_code: f.asset_code,
                    name: f.name,
                    category: f.category,
                    brand: f.brand || null,
                    model: f.model || null,
                    serial_number: f.serial_number || null,
                    acquired_at: f.acquired_at || null,
                    acquisition_cents: f.acquisition_cents ?? 0,
                    warranty_until: f.warranty_until || null,
                    useful_life_months: f.useful_life_months,
                    residual_percent: f.residual_percent,
                    condition: f.condition,
                    location: f.location || null,
                    responsible_person_id: f.responsible_person_id || null,
                    status: f.status,
                    maintenance_interval_days: f.maintenance_interval_days,
                    next_maintenance_at: f.next_maintenance_at || null,
                    notes: f.notes || null,
                    purchase:
                      !editing && f.registerPurchase && (f.acquisition_cents ?? 0) > 0
                        ? { supplier: f.supplier || null, due_date: f.due_date, installments: f.installments, account_id: f.account_id || null, paid: f.paid }
                        : null,
                  }),
                (r) => {
                  onClose();
                  const id = (r.data as { id?: string } | undefined)?.id;
                  if (!editing && id) router.push(`/equipamentos/${id}`);
                },
              )
            }
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Código patrimonial" required>
          <Input value={f.asset_code} onChange={(e) => set("asset_code", e.target.value)} />
        </Field>
        <Field label="Nome" required className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Ex.: Câmera Sony A7 IV" />
        </Field>
        <Field label="Categoria">
          <Input list="eq-categories" value={f.category} onChange={(e) => set("category", e.target.value)} />
          <datalist id="eq-categories">
            {EQUIPMENT_CATEGORIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Marca">
          <Input value={f.brand} onChange={(e) => set("brand", e.target.value)} />
        </Field>
        <Field label="Modelo">
          <Input value={f.model} onChange={(e) => set("model", e.target.value)} />
        </Field>
        <Field label="Número de série">
          <Input value={f.serial_number} onChange={(e) => set("serial_number", e.target.value)} />
        </Field>
        <Field label="Data de aquisição">
          <Input type="date" value={f.acquired_at} onChange={(e) => set("acquired_at", e.target.value)} />
        </Field>
        <Field label="Valor de aquisição">
          <MoneyInput value={f.acquisition_cents} onChange={(v) => set("acquisition_cents", v)} />
        </Field>
        <Field label="Garantia até">
          <Input type="date" value={f.warranty_until} onChange={(e) => set("warranty_until", e.target.value)} />
        </Field>
        <Field label="Vida útil (meses)" hint="Depreciação linear gerencial">
          <Input type="number" min={1} value={f.useful_life_months} onChange={(e) => set("useful_life_months", Math.max(1, Number(e.target.value) || 1))} />
        </Field>
        <Field label="Valor residual (%)">
          <Input type="number" min={0} max={100} value={f.residual_percent} onChange={(e) => set("residual_percent", Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
        </Field>
        <Field label="Estado de conservação">
          <Select value={f.condition} onChange={(e) => set("condition", e.target.value as Equipment["condition"])} options={Object.entries(CONDITIONS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Responsável">
          <Select value={f.responsible_person_id} onChange={(e) => set("responsible_person_id", e.target.value)} placeholder="—" options={people.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field label="Localização">
          <Input value={f.location} onChange={(e) => set("location", e.target.value)} />
        </Field>
        <Field label="Situação">
          <Select
            value={f.status}
            onChange={(e) => set("status", e.target.value as Equipment["status"])}
            options={Object.entries(EQUIPMENT_STATUS)
              .filter(([k]) => ["available", "in_use", "maintenance", "damaged"].includes(k) || k === editing?.status)
              .map(([value, s]) => ({ value, label: s.label }))}
          />
        </Field>
        <Field label="Manutenção preventiva a cada (dias)">
          <Input type="number" min={1} value={f.maintenance_interval_days ?? ""} onChange={(e) => set("maintenance_interval_days", e.target.value ? Number(e.target.value) : null)} />
        </Field>
        <Field label="Próxima manutenção">
          <Input type="date" value={f.next_maintenance_at} onChange={(e) => set("next_maintenance_at", e.target.value)} />
        </Field>
        <Field label="Observações" className="sm:col-span-3">
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>
        {!editing && canFinance && (
          <div className="rounded-lg border p-3 sm:col-span-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Checkbox checked={f.registerPurchase} onChange={(e) => set("registerPurchase", e.target.checked)} />
              Lançar a compra no financeiro (investimento — fora da DRE; entra pela depreciação)
            </label>
            {f.registerPurchase && (
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <Field label="Fornecedor">
                  <Input value={f.supplier} onChange={(e) => set("supplier", e.target.value)} />
                </Field>
                <Field label="1º vencimento">
                  <Input type="date" value={f.due_date} onChange={(e) => set("due_date", e.target.value)} />
                </Field>
                <Field label="Parcelas">
                  <Input type="number" min={1} max={36} value={f.installments} onChange={(e) => set("installments", Math.max(1, Math.min(36, Number(e.target.value) || 1)))} />
                </Field>
                <Field label="Conta">
                  <Select value={f.account_id} onChange={(e) => set("account_id", e.target.value)} placeholder="—" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
                </Field>
                <label className="flex items-center gap-2 self-end pb-2 text-sm sm:col-span-2">
                  <Checkbox checked={f.paid} onChange={(e) => set("paid", e.target.checked)} /> 1ª parcela já paga
                </label>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export interface EquipmentRow {
  eq: Equipment;
  responsible: string | null;
  bookValue: number;
  alert: string | null;
}

export function EquipmentList({
  rows,
  canEdit,
  canFinance,
  people,
  accounts,
  nextCode,
  today,
}: {
  rows: EquipmentRow[];
  canEdit: boolean;
  canFinance: boolean;
  people: Opt[];
  accounts: Opt[];
  nextCode: string;
  today: string;
}) {
  const router = useRouter();
  const [creating, setCreating] = React.useState(false);
  const [status, setStatus] = React.useState("current");
  const [category, setCategory] = React.useState("");
  const categories = [...new Set(rows.map((r) => r.eq.category))].sort();
  const visible = rows.filter(
    (r) => (status === "current" ? !["sold", "discarded", "lost"].includes(r.eq.status) : !status || r.eq.status === status) && (!category || r.eq.category === category),
  );
  const columns: Column<EquipmentRow>[] = [
    {
      key: "name",
      header: "Equipamento",
      cell: (r) => (
        <div>
          <p className="font-medium">
            <span className="text-muted-foreground">{r.eq.asset_code}</span> · {r.eq.name}
          </p>
          <p className="text-xs text-muted-foreground">{[r.eq.category, r.eq.brand, r.eq.model].filter(Boolean).join(" · ")}</p>
        </div>
      ),
      sortValue: (r) => r.eq.asset_code,
      searchValue: (r) => `${r.eq.asset_code} ${r.eq.name} ${r.eq.category} ${r.eq.brand ?? ""} ${r.eq.model ?? ""} ${r.eq.serial_number ?? ""} ${r.responsible ?? ""} ${r.eq.location ?? ""}`,
    },
    {
      key: "status",
      header: "Situação",
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={EQUIPMENT_STATUS[r.eq.status].tone}>{EQUIPMENT_STATUS[r.eq.status].label}</Badge>
          {r.alert && <Badge tone="warning">{r.alert}</Badge>}
        </div>
      ),
      sortValue: (r) => r.eq.status,
    },
    { key: "resp", header: "Responsável / local", cell: (r) => [r.responsible, r.eq.location].filter(Boolean).join(" · ") || "—", sortValue: (r) => r.responsible ?? "" },
    { key: "cond", header: "Conservação", cell: (r) => CONDITIONS[r.eq.condition] },
    { key: "acq", header: "Aquisição", align: "right", cell: (r) => formatBRL(r.eq.acquisition_cents), sortValue: (r) => r.eq.acquisition_cents },
    { key: "book", header: "Valor atual", align: "right", cell: (r) => formatBRL(r.bookValue), sortValue: (r) => r.bookValue },
  ];
  return (
    <Card>
      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(r) => r.eq.id}
        onRowClick={(r) => router.push(`/equipamentos/${r.eq.id}`)}
        searchPlaceholder="Buscar por código, nome, série, responsável..."
        initialSort={{ key: "name", dir: "asc" }}
        toolbar={
          <>
            <Select aria-label="Categoria" className="w-44" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Todas as categorias" options={categories.map((c) => ({ value: c, label: c }))} />
            <Select
              aria-label="Situação"
              className="w-40"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[{ value: "current", label: "No patrimônio" }, { value: "", label: "Todos" }, ...Object.entries(EQUIPMENT_STATUS).map(([value, s]) => ({ value, label: s.label }))]}
            />
            {canEdit && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> Novo equipamento
              </Button>
            )}
          </>
        }
      />
      <EquipmentDialog open={creating} onClose={() => setCreating(false)} editing={null} people={people} accounts={accounts} canFinance={canFinance} nextCode={nextCode} today={today} />
    </Card>
  );
}

type Mode = null | "edit" | "maintenance" | "loan" | "return" | "dispose";

export function EquipmentActions({
  eq,
  openLoan,
  people,
  accounts,
  canFinance,
  today,
}: {
  eq: Equipment;
  openLoan: EquipmentLoan | null;
  people: Opt[];
  accounts: Opt[];
  canFinance: boolean;
  today: string;
}) {
  const { pending, exec } = useAction();
  const [mode, setMode] = React.useState<Mode>(null);
  const [m, setM] = React.useState({ date: today, type: "preventive" as "preventive" | "corrective", description: "", provider: "", cost: null as number | null, expense: true, account: accounts[0]?.id ?? "", paid: false, completed: true });
  const [l, setL] = React.useState({ person: "", borrower: "", due: "", notes: "" });
  const [r, setR] = React.useState({ date: today, condition: eq.condition, notes: "" });
  const [d, setD] = React.useState({ status: "sold" as "sold" | "discarded" | "lost" | "damaged", reason: "", sale: null as number | null, account: accounts[0]?.id ?? "", date: today });
  const close = () => setMode(null);
  const removed = ["sold", "discarded", "lost"].includes(eq.status);
  const items: Array<{ m: Mode; label: string; show: boolean; danger?: boolean }> = [
    { m: "edit", label: "Editar", show: true },
    { m: "maintenance", label: "Registrar manutenção", show: !removed },
    { m: "loan", label: "Registrar empréstimo", show: !removed && !openLoan && ["available", "in_use"].includes(eq.status) },
    { m: "return", label: "Registrar devolução", show: !!openLoan },
    { m: "dispose", label: "Baixa (venda, descarte, perda)", show: !removed, danger: true },
  ];
  return (
    <>
      <details className="relative">
        <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted [&::-webkit-details-marker]:hidden">
          Ações <ChevronDown className="size-4" />
        </summary>
        <div className="absolute right-0 z-20 mt-2 w-60 rounded-xl border bg-card p-1.5 shadow-lg">
          {items
            .filter((i) => i.show)
            .map((i) => (
              <button
                key={i.m}
                type="button"
                onClick={(e) => {
                  (e.currentTarget.closest("details") as HTMLDetailsElement).open = false;
                  setMode(i.m);
                }}
                className={`block w-full cursor-pointer rounded-md px-3 py-2 text-left text-sm hover:bg-muted ${i.danger ? "text-danger" : ""}`}
              >
                {i.label}
              </button>
            ))}
        </div>
      </details>
      <EquipmentDialog open={mode === "edit"} onClose={close} editing={eq} people={people} accounts={accounts} canFinance={canFinance} nextCode={eq.asset_code} today={today} />

      <Dialog
        open={mode === "maintenance"}
        onClose={close}
        title="Registrar manutenção"
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button
              loading={pending}
              disabled={!m.description}
              onClick={() =>
                exec(
                  () =>
                    registerMaintenance({
                      equipment_id: eq.id,
                      date: m.date,
                      type: m.type,
                      description: m.description,
                      provider: m.provider || null,
                      cost_cents: m.cost ?? 0,
                      register_expense: canFinance && m.expense,
                      account_id: m.account || null,
                      paid: m.paid,
                      completed: m.completed,
                    }),
                  close,
                )
              }
            >
              Registrar
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Data">
            <Input type="date" value={m.date} onChange={(e) => setM({ ...m, date: e.target.value })} />
          </Field>
          <Field label="Tipo">
            <Select
              value={m.type}
              onChange={(e) => setM({ ...m, type: e.target.value as "preventive" })}
              options={[
                { value: "preventive", label: "Preventiva" },
                { value: "corrective", label: "Corretiva" },
              ]}
            />
          </Field>
          <Field label="Descrição" className="sm:col-span-2">
            <Textarea value={m.description} onChange={(e) => setM({ ...m, description: e.target.value })} rows={2} />
          </Field>
          <Field label="Prestador">
            <Input value={m.provider} onChange={(e) => setM({ ...m, provider: e.target.value })} />
          </Field>
          <Field label="Custo">
            <MoneyInput value={m.cost} onChange={(v) => setM({ ...m, cost: v })} />
          </Field>
          {canFinance && (m.cost ?? 0) > 0 && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={m.expense} onChange={(e) => setM({ ...m, expense: e.target.checked })} /> Lançar despesa no financeiro
              </label>
              {m.expense && (
                <Field label="Conta">
                  <Select value={m.account} onChange={(e) => setM({ ...m, account: e.target.value })} placeholder="—" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
                </Field>
              )}
              {m.expense && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={m.paid} onChange={(e) => setM({ ...m, paid: e.target.checked })} /> Já foi pago
                </label>
              )}
            </>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={m.completed} onChange={(e) => setM({ ...m, completed: e.target.checked })} /> Manutenção concluída (equipamento volta a ficar disponível)
          </label>
        </div>
      </Dialog>

      <Dialog
        open={mode === "loan"}
        onClose={close}
        title="Registrar empréstimo"
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button
              loading={pending}
              disabled={!l.person && !l.borrower}
              onClick={() => exec(() => loanEquipment({ equipment_id: eq.id, person_id: l.person || null, borrower_name: l.borrower || null, loaned_at: today, due_back_at: l.due || null, notes: l.notes || null }), close)}
            >
              Registrar
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Colaborador">
            <Select value={l.person} onChange={(e) => setL({ ...l, person: e.target.value })} placeholder="—" options={people.map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
          <Field label="Ou terceiro (nome)">
            <Input value={l.borrower} onChange={(e) => setL({ ...l, borrower: e.target.value })} />
          </Field>
          <Field label="Devolução prevista">
            <Input type="date" value={l.due} onChange={(e) => setL({ ...l, due: e.target.value })} />
          </Field>
          <Field label="Observações" className="sm:col-span-2">
            <Input value={l.notes} onChange={(e) => setL({ ...l, notes: e.target.value })} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={mode === "return"}
        onClose={close}
        title="Registrar devolução"
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button loading={pending} onClick={() => exec(() => returnEquipment({ loan_id: openLoan!.id, returned_at: r.date, condition: r.condition, notes: r.notes || undefined }), close)}>
              Confirmar devolução
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Data">
            <Input type="date" value={r.date} onChange={(e) => setR({ ...r, date: e.target.value })} />
          </Field>
          <Field label="Estado na devolução">
            <Select value={r.condition} onChange={(e) => setR({ ...r, condition: e.target.value as Equipment["condition"] })} options={Object.entries(CONDITIONS).map(([value, label]) => ({ value, label }))} />
          </Field>
          <Field label="Observações" className="sm:col-span-2">
            <Input value={r.notes} onChange={(e) => setR({ ...r, notes: e.target.value })} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={mode === "dispose"}
        onClose={close}
        title="Baixa patrimonial"
        description="O registro e o histórico são mantidos; o item deixa de compor o patrimônio."
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              loading={pending}
              disabled={d.reason.trim().length < 3}
              onClick={() => exec(() => disposeEquipment({ id: eq.id, status: d.status, reason: d.reason, sale_cents: d.status === "sold" ? d.sale : null, account_id: d.account || null, date: d.date }), close)}
            >
              Confirmar baixa
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Motivo">
            <Select
              value={d.status}
              onChange={(e) => setD({ ...d, status: e.target.value as typeof d.status })}
              options={[
                { value: "sold", label: "Venda" },
                { value: "discarded", label: "Descarte" },
                { value: "lost", label: "Extravio / roubo" },
                { value: "damaged", label: "Dano (mantém no patrimônio)" },
              ]}
            />
          </Field>
          <Field label="Data">
            <Input type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
          </Field>
          {d.status === "sold" && canFinance && (
            <>
              <Field label="Valor da venda">
                <MoneyInput value={d.sale} onChange={(v) => setD({ ...d, sale: v })} />
              </Field>
              <Field label="Conta de recebimento">
                <Select value={d.account} onChange={(e) => setD({ ...d, account: e.target.value })} placeholder="—" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
              </Field>
            </>
          )}
          <Field label="Justificativa (obrigatória)" className="sm:col-span-2">
            <Textarea value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} rows={2} />
          </Field>
        </div>
        {d.status === "lost" && (
          <div className="mt-4">
            <Notice tone="warning">Registre o boletim de ocorrência nos anexos do equipamento, se houver.</Notice>
          </div>
        )}
      </Dialog>
    </>
  );
}
