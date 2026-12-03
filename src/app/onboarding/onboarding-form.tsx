"use client";

import * as React from "react";
import { toast } from "sonner";
import { createOrganization, signOut } from "@/actions/auth";
import { Button, Card, Field, Input } from "@/components/ui/primitives";

export function OnboardingForm() {
  const [name, setName] = React.useState("");
  const [pending, start] = React.useTransition();
  return (
    <Card className="p-6">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await createOrganization({ name });
            if (r && !r.ok) toast.error(r.error);
          });
        }}
      >
        <Field label="Nome da empresa" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Agência Horizonte" required />
        </Field>
        <Button type="submit" loading={pending}>
          Criar ambiente
        </Button>
        <Button variant="ghost" onClick={() => start(() => signOut())}>
          Sair
        </Button>
      </form>
    </Card>
  );
}
