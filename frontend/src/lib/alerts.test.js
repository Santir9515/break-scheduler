import { describe, it, expect } from "vitest";
import { mergeAlerts, unseenCount, MAX_ALERTS } from "./alerts";

const al = (id, ts) => ({ id, timestamp: ts });

describe("avisos al supervisor", () => {
  it("une sin repetir y ordena del más viejo al más nuevo", () => {
    const a = al("a", "2026-12-17T10:00:00Z"), b = al("b", "2026-12-17T09:00:00Z");
    expect(mergeAlerts([a], [b, a]).map(x => x.id)).toEqual(["b", "a"]);
  });

  it("se queda con los últimos", () => {
    const many = Array.from({ length: MAX_ALERTS + 5 }, (_, i) => al(`x${i}`, new Date(Date.UTC(2026, 11, 17, 0, i)).toISOString()));
    const out = mergeAlerts(many);
    expect(out).toHaveLength(MAX_ALERTS);
    expect(out.at(-1).id).toBe(`x${MAX_ALERTS + 4}`);
  });

  it("cuenta los posteriores a la última vez que los vio", () => {
    const list = [al("a", "2026-12-17T09:00:00Z"), al("b", "2026-12-17T11:00:00Z")];
    expect(unseenCount(list, null)).toBe(2);
    expect(unseenCount(list, "2026-12-17T10:00:00Z")).toBe(1);
  });
});
