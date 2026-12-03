"use client";

import * as React from "react";
import { ArrowUp, Bot, RotateCcw, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, Notice, Textarea } from "@/components/ui/primitives";
import { askAssistantAction } from "@/actions/assistant";
import { cn } from "@/lib/utils";

interface Turn {
  role: "user" | "assistant";
  content: string;
}

const STORAGE = "af_assistant_chat";

/** Renderização simples e segura (sem HTML): listas, negrito e quebras de linha. */
function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const bullet = /^[-•*]\s+/.test(trimmed);
        const heading = /^#{1,4}\s+/.test(trimmed);
        const content = trimmed.replace(/^[-•*]\s+/, "").replace(/^#{1,4}\s+/, "");
        const parts = content.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).map((p, j) =>
          p.startsWith("**") && p.endsWith("**") ? (
            <strong key={j}>{p.slice(2, -2)}</strong>
          ) : p.startsWith("_") && p.endsWith("_") && p.length > 2 ? (
            <em key={j} className="text-muted-foreground">
              {p.slice(1, -1)}
            </em>
          ) : (
            <React.Fragment key={j}>{p}</React.Fragment>
          ),
        );
        if (heading) return <p key={i} className="pt-1 font-semibold">{parts}</p>;
        return bullet ? (
          <p key={i} className="flex gap-2 pl-1">
            <span className="text-muted-foreground">•</span>
            <span>{parts}</span>
          </p>
        ) : (
          <p key={i}>{parts}</p>
        );
      })}
    </div>
  );
}

export function AssistantChat({ aiOn, suggestions }: { aiOn: boolean; suggestions: string[] }) {
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [text, setText] = React.useState("");
  const [pending, start] = React.useTransition();
  const endRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE);
      if (saved) setTurns(JSON.parse(saved) as Turn[]);
    } catch {
      /* ignora */
    }
  }, []);
  React.useEffect(() => {
    sessionStorage.setItem(STORAGE, JSON.stringify(turns.slice(-30)));
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const ask = (question: string) => {
    const q = question.trim();
    if (!q || pending) return;
    const history = turns.slice(-10);
    setTurns((t) => [...t, { role: "user", content: q }]);
    setText("");
    start(async () => {
      const r = await askAssistantAction({ question: q, history });
      if (!r.ok || !r.data) {
        toast.error(r.ok ? "Sem resposta." : r.error);
        setTurns((t) => t.slice(0, -1));
        setText(q);
        return;
      }
      setTurns((t) => [...t, { role: "assistant", content: r.data!.answer }]);
    });
  };

  return (
    <div className="grid gap-4">
      {aiOn ? (
        <Notice tone="info" title="IA ativa (somente leitura)">
          O assistente consulta os dados do sistema e não altera registros, não envia mensagens e não oferece condições. Para responder, os dados consultados são enviados ao provedor de IA.
        </Notice>
      ) : (
        <Notice tone="neutral" title="Modo sem IA">
          ANTHROPIC_API_KEY não configurada. As perguntas são respondidas por regras locais, com os mesmos cálculos e sem enviar dados para fora.
        </Notice>
      )}

      <Card className="flex min-h-[420px] flex-col">
        <div className="flex-1 space-y-4 p-4" aria-live="polite">
          {!turns.length && (
            <div className="py-6 text-center">
              <Sparkles className="mx-auto size-6 text-brand" aria-hidden />
              <p className="mt-2 text-sm font-medium">Experimente perguntar</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)} className="cursor-pointer rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-brand hover:text-foreground">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className={cn("flex gap-3", t.role === "user" && "flex-row-reverse")}>
              <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full", t.role === "user" ? "bg-muted" : "bg-brand/10 text-brand")}>
                {t.role === "user" ? <UserRound className="size-4" /> : <Bot className="size-4" />}
              </span>
              <div className={cn("max-w-[85%] rounded-xl px-3.5 py-2.5", t.role === "user" ? "bg-brand text-white" : "border bg-card")}>
                {t.role === "user" ? <p className="whitespace-pre-line text-sm">{t.content}</p> : <RichText text={t.content} />}
              </div>
            </div>
          ))}
          {pending && (
            <div className="flex gap-3">
              <span className="flex size-7 items-center justify-center rounded-full bg-brand/10 text-brand">
                <Bot className="size-4" />
              </span>
              <div className="rounded-xl border px-3.5 py-2.5 text-sm text-muted-foreground">Consultando os dados…</div>
            </div>
          )}
          <div ref={endRef} />
        </div>
        <form
          className="flex items-end gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            ask(text);
          }}
        >
          {turns.length > 0 && (
            <Button type="button" variant="ghost" size="icon" aria-label="Nova conversa" onClick={() => setTurns([])}>
              <RotateCcw className="size-4" />
            </Button>
          )}
          <Textarea
            rows={1}
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(text);
              }
            }}
            placeholder="Ex.: Quanto teremos em caixa nos próximos 60 dias?"
            className="min-h-10 flex-1 resize-none"
          />
          <Button type="submit" size="icon" aria-label="Enviar pergunta" loading={pending} disabled={!text.trim()}>
            <ArrowUp className="size-4" />
          </Button>
        </form>
      </Card>
    </div>
  );
}
