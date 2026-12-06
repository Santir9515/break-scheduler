import { describe, it, expect, vi, afterEach } from "vitest";
import { t2m, m2t, workedMins, lunchFor, breakEndOf, localISODate, tomorrowISO } from "./time";

describe("horarios", () => {
  it("convierte HH:MM ↔ minutos", () => {
    expect(t2m("09:30")).toBe(570);
    expect(t2m("")).toBe(0);
    expect(m2t(570)).toBe("09:30");
    expect(m2t(1500)).toBe("01:00"); // pasa la medianoche
    expect(m2t(-30)).toBe("23:30");
  });

  it("calcula horas y almuerzo (5 min por hora), también en turnos nocturnos", () => {
    expect(workedMins("09:00","18:00")).toBe(540);
    expect(workedMins("22:00","06:00")).toBe(480);
    expect(lunchFor("09:00","18:00")).toBe(45);
    expect(lunchFor("09:00","15:30")).toBe(30); // 6,5 h → 6 h completas
    expect(breakEndOf("23:45",30)).toBe("00:15");
  });
});

describe("fecha de mañana", () => {
  afterEach(() => vi.useRealTimers());

  it("usa la fecha local aunque en UTC ya sea otro día", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026,11,5,22,30)); // 5/12 22:30 hora local
    expect(tomorrowISO()).toBe("2026-12-06");
    vi.setSystemTime(new Date(2026,11,31,23,59));
    expect(tomorrowISO()).toBe("2027-01-01");
  });

  it("formatea con ceros a la izquierda", () => {
    expect(localISODate(new Date(2026,0,5))).toBe("2026-01-05");
  });
});
