import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AgencyFlow — Gestão da agência",
    short_name: "AgencyFlow",
    description: "Gestão financeira e administrativa para agências de marketing.",
    lang: "pt-BR",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f6f7f7",
    theme_color: "#059669",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Lançamentos", url: "/financeiro", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Cobranças", url: "/cobrancas", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Assistente IA", url: "/assistente", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
