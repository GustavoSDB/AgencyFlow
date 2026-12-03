import "server-only";
import { timingSafeEqual } from "node:crypto";

/** Rotinas agendadas: exige "Authorization: Bearer <CRON_SECRET>". */
export function isAuthorizedCron(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
