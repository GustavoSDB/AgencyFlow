"use client";

import * as React from "react";
import { toast } from "sonner";
import { requestPasswordReset, signIn, signUp } from "@/actions/auth";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { StateTabs } from "@/components/ui/data";

export function LoginForm({ next, error }: { next?: string; error?: string }) {
  const [mode, setMode] = React.useState<"login" | "signup" | "reset">("login");
  const [pending, start] = React.useTransition();
  const [form, setForm] = React.useState({ name: "", email: "", password: "" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  React.useEffect(() => {
    if (error) toast.error("Não foi possível concluir a autenticação. Tente novamente.");
  }, [error]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const result =
        mode === "login"
          ? await signIn({ email: form.email, password: form.password, next })
          : mode === "signup"
            ? await signUp(form)
            : await requestPasswordReset(form.email);
      if (result && !result.ok) toast.error(result.error);
      else if (result?.message) toast.success(result.message);
    });
  };

  return (
    <Card className="p-6">
      {mode !== "reset" && (
        <StateTabs
          value={mode}
          onChange={(v) => setMode(v as "login" | "signup")}
          tabs={[
            { value: "login", label: "Entrar" },
            { value: "signup", label: "Criar conta" },
          ]}
        />
      )}
      {mode === "reset" && <h2 className="mb-4 text-sm font-semibold">Redefinir senha</h2>}
      <form onSubmit={submit} className="flex flex-col gap-4">
        {mode === "signup" && (
          <Field label="Seu nome" required>
            <Input value={form.name} onChange={set("name")} autoComplete="name" required />
          </Field>
        )}
        <Field label="E-mail" required>
          <Input type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
        </Field>
        {mode !== "reset" && (
          <Field label="Senha" required hint={mode === "signup" ? "Mínimo de 8 caracteres." : undefined}>
            <Input
              type="password"
              value={form.password}
              onChange={set("password")}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              required
              minLength={8}
            />
          </Field>
        )}
        <Button type="submit" loading={pending} className="mt-1">
          {mode === "login" ? "Entrar" : mode === "signup" ? "Criar conta" : "Enviar link"}
        </Button>
        {mode === "login" ? (
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setMode("reset")}>
            Esqueci minha senha
          </button>
        ) : mode === "reset" ? (
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setMode("login")}>
            Voltar para o login
          </button>
        ) : null}
      </form>
    </Card>
  );
}
