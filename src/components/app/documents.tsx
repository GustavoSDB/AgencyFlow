"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Paperclip, Trash2, Upload } from "lucide-react";
import { Button, Card, CardHeader, Select } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/data";
import { deleteDocument, documentUrl, uploadDocument } from "@/actions/documents";
import { formatDateTimeBR } from "@/lib/dates";
import type { DocumentRow } from "@/lib/types";

const KINDS = [
  { value: "file", label: "Arquivo" },
  { value: "contract", label: "Contrato" },
  { value: "invoice", label: "Nota fiscal" },
  { value: "receipt", label: "Comprovante" },
  { value: "photo", label: "Foto" },
];

function size(bytes: number | null) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function DocumentsPanel({
  entityType,
  entityId,
  documents,
  canEdit,
  title = "Documentos",
  defaultKind = "file",
}: {
  entityType: string;
  entityId: string;
  documents: DocumentRow[];
  canEdit: boolean;
  title?: string;
  defaultKind?: string;
}) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [kind, setKind] = React.useState(defaultKind);
  const [pending, start] = React.useTransition();
  const [removing, setRemoving] = React.useState<string | null>(null);

  const upload = (file: File) => {
    const form = new FormData();
    form.set("entity_type", entityType);
    form.set("entity_id", entityId);
    form.set("kind", kind);
    form.set("file", file);
    start(async () => {
      const r = await uploadDocument(form);
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(r.message);
        router.refresh();
      }
      if (input.current) input.current.value = "";
    });
  };

  const open = (id: string) =>
    start(async () => {
      const r = await documentUrl(id);
      if (!r.ok || !r.data) {
        toast.error(r.ok ? "Arquivo indisponível" : r.error);
        return;
      }
      window.open(r.data.url, "_blank", "noopener,noreferrer");
    });

  return (
    <Card>
      <CardHeader
        title={title}
        description="Arquivos privados — acessíveis apenas por usuários com permissão, via link temporário."
        action={
          canEdit && (
            <div className="flex items-center gap-2">
              <Select aria-label="Tipo do arquivo" className="h-8 w-36 text-xs" value={kind} onChange={(e) => setKind(e.target.value)} options={KINDS} />
              <Button size="sm" variant="outline" loading={pending} onClick={() => input.current?.click()}>
                <Upload /> Anexar
              </Button>
              <input
                ref={input}
                type="file"
                className="hidden"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv"
                onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              />
            </div>
          )
        }
      />
      <div className="px-5 pb-4">
        {!documents.length ? (
          <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
            <Paperclip className="size-4" /> Nenhum arquivo anexado.
          </p>
        ) : (
          <ul className="divide-y">
            {documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
                <button type="button" onClick={() => open(d.id)} className="flex min-w-0 cursor-pointer items-center gap-2 text-left text-sm hover:text-brand">
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{d.name}</span>
                </button>
                <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                  <span>{KINDS.find((k) => k.value === d.kind)?.label ?? d.kind}</span>
                  <span className="hidden sm:inline">{size(d.size_bytes)}</span>
                  <span className="hidden md:inline">{formatDateTimeBR(d.created_at)}</span>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Remover ${d.name}`} onClick={() => setRemoving(d.id)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remover arquivo"
        description="O arquivo será excluído do armazenamento. A remoção fica registrada na auditoria."
        destructive
        loading={pending}
        confirmLabel="Remover"
        onConfirm={() =>
          start(async () => {
            const r = await deleteDocument({ id: removing! });
            if (!r.ok) toast.error(r.error);
            else {
              toast.success(r.message);
              setRemoving(null);
              router.refresh();
            }
          })
        }
      />
    </Card>
  );
}
