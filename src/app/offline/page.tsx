import { WifiOff } from "lucide-react";

export const metadata = { title: "Sem conexão" };

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <WifiOff className="mx-auto size-10 text-muted-foreground" aria-hidden />
        <h1 className="mt-4 text-lg font-semibold">Você está sem conexão</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Por segurança, os dados financeiros não ficam salvos no aparelho. Assim que a internet voltar, recarregue a página para continuar.
        </p>
      </div>
    </main>
  );
}
