import { redirect } from "next/navigation";

/** Destino dos links de convite e redefinição de senha. */
export default function AccountRedirect() {
  redirect("/configuracoes?aba=conta");
}
