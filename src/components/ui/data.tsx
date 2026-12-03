"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { centsToInput, formatBRL, toCents } from "@/lib/money";
import { Button, Dialog, Field, Input, Select, Textarea } from "./primitives";

// ----------------------------------------------------------------------
// MoneyInput: digita "1.234,56"; entrega centavos inteiros
// ----------------------------------------------------------------------
export function MoneyInput({
  value,
  onChange,
  placeholder = "0,00",
  prefix = "R$",
  ...rest
}: {
  value: number | null;
  onChange: (cents: number | null) => void;
  placeholder?: string;
  prefix?: string;
  id?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const [text, setText] = React.useState(centsToInput(value));
  const [focused, setFocused] = React.useState(false);
  React.useEffect(() => {
    if (!focused) setText(value === null ? "" : centsToInput(value).replace(/\B(?=(\d{3})+(?!\d))/g, "."));
  }, [value, focused]);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{prefix}</span>
      <Input
        {...rest}
        inputMode="decimal"
        className="pl-9 text-right tabular"
        placeholder={placeholder}
        value={text}
        onFocus={() => {
          setFocused(true);
          setText(centsToInput(value));
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          const cents = toCents(e.target.value);
          onChange(Number.isNaN(cents) ? null : cents);
        }}
      />
    </div>
  );
}

// ----------------------------------------------------------------------
// Page header
// ----------------------------------------------------------------------
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-64">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ----------------------------------------------------------------------
// Tabs por link (estado na URL, preserva filtros)
// ----------------------------------------------------------------------
export function LinkTabs({ tabs, param = "aba", current }: { tabs: Array<{ value: string; label: string; count?: number }>; param?: string; current: string }) {
  const pathname = usePathname();
  const search = useSearchParams();
  return (
    <div className="no-print mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b [scrollbar-width:thin]">
      {tabs.map((t) => {
        const params = new URLSearchParams(search.toString());
        params.set(param, t.value);
        const active = current === t.value;
        return (
          <Link
            key={t.value}
            href={`${pathname}?${params.toString()}`}
            scroll={false}
            className={cn(
              "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
              active ? "border-brand font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.count !== undefined && <span className="rounded bg-muted px-1.5 text-xs text-muted-foreground">{t.count}</span>}
          </Link>
        );
      })}
    </div>
  );
}

export function StateTabs({ tabs, value, onChange }: { tabs: Array<{ value: string; label: string }>; value: string; onChange: (v: string) => void }) {
  return (
    <div className="mb-4 inline-flex rounded-lg bg-muted p-1">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          onClick={() => onChange(t.value)}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            value === t.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ----------------------------------------------------------------------
// DataTable: busca, ordenação e paginação no cliente
// ----------------------------------------------------------------------
export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number | null;
  searchValue?: (row: T) => string;
  align?: "left" | "right" | "center";
  className?: string;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  searchPlaceholder = "Buscar...",
  toolbar,
  empty,
  pageSize = 25,
  initialSort,
  footer,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  searchPlaceholder?: string | false;
  toolbar?: React.ReactNode;
  empty?: React.ReactNode;
  pageSize?: number;
  initialSort?: { key: string; dir: "asc" | "desc" };
  footer?: React.ReactNode;
}) {
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState(initialSort ?? null);
  const [page, setPage] = React.useState(0);

  const filtered = React.useMemo(() => {
    const q = query
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "");
    let list = rows;
    if (q) {
      list = rows.filter((r) =>
        columns.some((c) => {
          const v = c.searchValue ? c.searchValue(r) : c.sortValue ? String(c.sortValue(r) ?? "") : "";
          return v
            .toLowerCase()
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, "")
            .includes(q);
        }),
      );
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col?.sortValue) {
        list = [...list].sort((a, b) => {
          const va = col.sortValue!(a);
          const vb = col.sortValue!(b);
          if (va === vb) return 0;
          if (va === null || va === undefined) return 1;
          if (vb === null || vb === undefined) return -1;
          const r = va < vb ? -1 : 1;
          return sort.dir === "asc" ? r : -r;
        });
      }
    }
    return list;
  }, [rows, columns, query, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * pageSize, current * pageSize + pageSize);

  return (
    <div>
      {(searchPlaceholder !== false || toolbar) && (
        <div className="no-print flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:items-center">
          {searchPlaceholder !== false && (
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={searchPlaceholder}
                className="pl-8"
              />
            </div>
          )}
          {toolbar && <div className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">{toolbar}</div>}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    "px-4 py-2.5 font-medium whitespace-nowrap",
                    c.align === "right" && "text-right",
                    c.align === "center" && "text-center",
                    c.sortValue && "cursor-pointer select-none hover:text-foreground",
                  )}
                  onClick={() => {
                    if (!c.sortValue) return;
                    setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: "asc" }));
                  }}
                >
                  <span className="inline-flex items-center gap-1">
                    {c.header}
                    {sort?.key === c.key && (sort.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn("border-b last:border-0", onRowClick && "cursor-pointer hover:bg-muted/50")}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn("px-4 py-2.5 align-middle", c.align === "right" && "text-right tabular", c.align === "center" && "text-center", c.className)}
                  >
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footer && <tfoot>{footer}</tfoot>}
        </table>
        {!visible.length && (empty ?? <p className="px-4 py-10 text-center text-sm text-muted-foreground">Nenhum registro encontrado.</p>)}
      </div>
      {pages > 1 && (
        <div className="no-print flex items-center justify-between border-t px-4 py-2 text-xs text-muted-foreground">
          <span>
            {filtered.length} registros · página {current + 1} de {pages}
          </span>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon-sm" onClick={() => setPage(current - 1)} disabled={current === 0} aria-label="Anterior">
              <ChevronLeft />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => setPage(current + 1)} disabled={current >= pages - 1} aria-label="Próxima">
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------
// Confirmação (com motivo opcional/obrigatório)
// ----------------------------------------------------------------------
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirmar",
  destructive,
  reason,
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  reason?: "optional" | "required";
  loading?: boolean;
}) {
  const [text, setText] = React.useState("");
  React.useEffect(() => {
    if (open) setText("");
  }, [open]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Voltar
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            loading={loading}
            disabled={reason === "required" && !text.trim()}
            onClick={() => onConfirm(text.trim())}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description && <div className="text-sm text-muted-foreground">{description}</div>}
      {reason && (
        <Field label={reason === "required" ? "Motivo (obrigatório, fica registrado na auditoria)" : "Motivo (opcional)"} className="mt-4">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} />
        </Field>
      )}
    </Dialog>
  );
}

// ----------------------------------------------------------------------
// Filtro de período (mês, trimestre, semestre, ano, personalizado) via URL
// ----------------------------------------------------------------------
export function PeriodFilter({ kind, reference, from, to }: { kind: string; reference: string; from: string; to: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const push = (patch: Record<string, string>) => {
    const params = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(patch)) params.set(k, v);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        aria-label="Tipo de período"
        className="w-36"
        value={kind}
        onChange={(e) => push({ periodo: e.target.value })}
        options={[
          { value: "month", label: "Mês" },
          { value: "quarter", label: "Trimestre" },
          { value: "semester", label: "Semestre" },
          { value: "year", label: "Ano" },
          { value: "custom", label: "Personalizado" },
        ]}
      />
      {kind === "custom" ? (
        <>
          <Input type="date" aria-label="De" className="w-40" value={from} onChange={(e) => e.target.value && push({ de: e.target.value })} />
          <Input type="date" aria-label="Até" className="w-40" value={to} onChange={(e) => e.target.value && push({ ate: e.target.value })} />
        </>
      ) : (
        <Input type="month" aria-label="Referência" className="w-40" value={reference.slice(0, 7)} onChange={(e) => e.target.value && push({ ref: `${e.target.value}-01` })} />
      )}
    </div>
  );
}

// ----------------------------------------------------------------------
// Valores
// ----------------------------------------------------------------------
export function Money({ cents, className, colored, compact }: { cents: number; className?: string; colored?: boolean; compact?: boolean }) {
  return (
    <span className={cn("tabular", colored && (cents < 0 ? "text-danger" : cents > 0 ? "text-success" : ""), className)}>
      {formatBRL(cents, { compact })}
    </span>
  );
}
