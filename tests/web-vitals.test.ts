import { describe, expect, it } from "vitest";
import { rate, vitalsVerdict } from "@/lib/web-vitals";
import { parsePageSpeed } from "@/server/engine/checks/pagespeed";

describe("Core Web Vitals verdict", () => {
  it("passes when LCP, CLS and TBT are all good", () => {
    expect(vitalsVerdict({ lcpMs: 1766, cls: 0, inpMs: null, tbtMs: 150 })).toEqual({ pass: true, failing: [], responsiveness: "tbtMs" });
  });

  it("fails and names the metrics that are not good", () => {
    const v = vitalsVerdict({ lcpMs: 3100, cls: 0.05, inpMs: null, tbtMs: 420 });
    expect(v?.pass).toBe(false);
    expect(v?.failing).toEqual(["LCP 3.1 s", "TBT 420 ms"]);
  });

  it("judges responsiveness by real-user INP when there is some", () => {
    const v = vitalsVerdict({ lcpMs: 2000, cls: 0.02, inpMs: 250, tbtMs: 50 });
    expect(v).toEqual({ pass: false, failing: ["INP 250 ms"], responsiveness: "inpMs" });
  });

  it("gives no verdict without the metrics", () => {
    expect(vitalsVerdict({ lcpMs: null, cls: 0, inpMs: null, tbtMs: 10 })).toBeNull();
  });

  it("rates at Google's limits", () => {
    expect(rate("lcpMs", 2500)).toBe("good");
    expect(rate("lcpMs", 2501)).toBe("needs-improvement");
    expect(rate("cls", 0.3)).toBe("poor");
  });

  it("reads total blocking time from a Lighthouse report", () => {
    const r = parsePageSpeed({ lighthouseResult: { audits: { "total-blocking-time": { numericValue: 312.4 } } } });
    expect(r.tbtMs).toBe(312);
  });
});
