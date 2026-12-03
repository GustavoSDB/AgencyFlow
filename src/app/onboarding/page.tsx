import { redirect } from "next/navigation";
import { getContext } from "@/lib/auth/context";
import { OnboardingForm } from "./onboarding-form";

export const metadata = { title: "Configurar empresa" };

export default async function OnboardingPage() {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  if (ctx.org) redirect("/");
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md">
        <h1 className="text-xl font-semibold">Vamos configurar sua agência</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">
          Criaremos um ambiente com categorias financeiras, departamentos, régua de cobrança e alertas já configurados. Você será o
          proprietário e poderá convidar sua equipe depois.
        </p>
        <OnboardingForm />
        <p className="mt-6 text-xs text-muted-foreground">
          Se você recebeu um convite, peça ao proprietário para reenviá-lo para {ctx.user.email}. Convites aceitos aparecem aqui
          automaticamente.
        </p>
      </div>
    </div>
  );
}
