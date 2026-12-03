import { z } from "zod";

/** Esquemas reutilizáveis de validação (servidor e cliente). */
export const zId = z.uuid("Registro inválido");
export const zOptId = z.uuid().nullable().optional().transform((v) => v ?? null);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
export const zOptDate = z
  .string()
  .nullable()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Data inválida");
export const zCents = z.number({ error: "Informe o valor" }).int("Valor inválido").positive("O valor deve ser maior que zero").max(1e13, "Valor muito alto");
export const zCentsZero = z.number({ error: "Informe o valor" }).int("Valor inválido").min(0, "O valor não pode ser negativo").max(1e13);
export const zText = (label: string, min = 1, max = 300) =>
  z
    .string({ error: `Informe ${label}` })
    .trim()
    .min(min, `Informe ${label}`)
    .max(max, `${label} muito longo`);
export const zOptText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
export const zReason = z.string().trim().min(3, "Informe o motivo (fica registrado na auditoria)").max(500);
