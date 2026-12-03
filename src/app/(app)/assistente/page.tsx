import { requireContext } from "@/lib/auth/context";
import { isAIConfigured } from "@/lib/ai/assistant";
import { SUGGESTED_QUESTIONS } from "@/lib/ai/fallback";
import { PageHeader } from "@/components/ui/data";
import { AssistantChat } from "./assistant-chat";

export const metadata = { title: "Assistente IA" };

export default async function AssistantPage() {
  await requireContext("ai.use");
  const aiOn = isAIConfigured();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Assistente IA"
        description="Pergunte sobre faturamento, despesas, clientes, caixa, metas, ferramentas e equipamentos. As respostas usam somente os dados do sistema que você tem permissão para ver."
      />
      <AssistantChat aiOn={aiOn} suggestions={SUGGESTED_QUESTIONS} />
    </div>
  );
}
