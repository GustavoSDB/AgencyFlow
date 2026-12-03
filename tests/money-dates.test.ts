import { describe, expect, it } from "vitest";
import { centsToInput, formatBRL, percentOf, splitCents, toCents } from "@/lib/money";
import {
  addMonths,
  dateForDay,
  formatDateBR,
  formatMonthBR,
  parseDateBR,
  resolvePeriod,
  todayISO,
  weekStart,
  zonedTimeToUtc,
} from "@/lib/dates";

describe("money", () => {
  it("converte entradas brasileiras para centavos", () => {
    expect(toCents("1.234,56")).toBe(123456);
    expect(toCents("1234,5")).toBe(123450);
    expect(toCents("R$ 2.500")).toBe(250000);
    expect(toCents("99.90")).toBe(9990);
    expect(toCents("1,234.56")).toBe(123456);
    expect(toCents("-50,5")).toBe(-5050);
    expect(toCents("0,01")).toBe(1);
    expect(Number.isNaN(toCents("abc"))).toBe(true);
    expect(Number.isNaN(toCents("1,234"))).toBe(true); // 3 casas decimais: ambíguo
    expect(Number.isNaN(toCents(""))).toBe(true);
  });

  it("evita erros de ponto flutuante", () => {
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(19.99)).toBe(1999);
  });

  it("formata em reais", () => {
    expect(formatBRL(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
    expect(centsToInput(123456)).toBe("1234,56");
    expect(centsToInput(5)).toBe("0,05");
  });

  it("divide parcelas sem perder centavos", () => {
    const parts = splitCents(100_000, 3);
    expect(parts).toEqual([33_334, 33_333, 33_333]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100_000);
  });

  it("calcula percentuais com arredondamento", () => {
    expect(percentOf(10_001, 15)).toBe(1500);
    expect(percentOf(333, 50)).toBe(167);
  });
});

describe("dates", () => {
  it("usa o fuso de Brasília para o dia atual", () => {
    // 02:00 UTC de 04/12 ainda é 03/12 em Brasília (UTC-3)
    expect(todayISO(new Date("2026-12-04T02:00:00Z"))).toBe("2026-12-03");
    expect(todayISO(new Date("2026-12-04T03:30:00Z"))).toBe("2026-12-04");
  });

  it("ajusta vencimentos para meses curtos", () => {
    expect(dateForDay(2026, 2, 31)).toBe("2026-02-28");
    expect(dateForDay(2028, 2, 30)).toBe("2028-02-29");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  });

  it("formata e interpreta datas no padrão brasileiro", () => {
    expect(formatDateBR("2026-12-03")).toBe("03/12/2026");
    expect(parseDateBR("31/12/2026")).toBe("2026-12-31");
    expect(parseDateBR("31/02/2026")).toBeNull();
    expect(formatMonthBR("2026-03")).toBe("março/2026");
  });

  it("resolve períodos de filtro", () => {
    expect(resolvePeriod("quarter", "2026-11-20")).toMatchObject({ from: "2026-10-01", to: "2026-12-31" });
    expect(resolvePeriod("semester", "2026-03-02")).toMatchObject({ from: "2026-01-01", to: "2026-06-30" });
    expect(resolvePeriod("month", "2026-02-10")).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(resolvePeriod("custom", "2026-02-10", "2026-01-05", "2026-01-20")).toMatchObject({ from: "2026-01-05", to: "2026-01-20" });
  });

  it("converte horário local de Brasília para UTC", () => {
    expect(zonedTimeToUtc("2026-12-03", "09:00").toISOString()).toBe("2026-12-03T12:00:00.000Z");
  });

  it("calcula início da semana (segunda-feira)", () => {
    expect(weekStart("2026-12-03")).toBe("2026-11-30"); // quinta -> segunda
    expect(weekStart("2026-12-06")).toBe("2026-11-30"); // domingo -> segunda anterior
  });
});
