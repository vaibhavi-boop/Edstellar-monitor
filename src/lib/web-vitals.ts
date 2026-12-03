/**
 * Core Web Vitals pass/fail, with Google's "good" and "poor" limits
 * (web.dev/articles/vitals). A report passes when LCP, CLS and responsiveness
 * are all good. Responsiveness is INP when real-user data exists (PageSpeed
 * Insights with an API key); a lab-only Lighthouse run has no INP, so Total
 * Blocking Time, Lighthouse's lab stand-in for it, is used instead.
 */
export const VITALS = {
  lcpMs: { good: 2500, poor: 4000, label: "LCP" },
  cls: { good: 0.1, poor: 0.25, label: "CLS" },
  inpMs: { good: 200, poor: 500, label: "INP" },
  tbtMs: { good: 200, poor: 600, label: "TBT" },
} as const;

export type VitalKey = keyof typeof VITALS;
export type Rating = "good" | "needs-improvement" | "poor";

export function rate(key: VitalKey, value: number | null | undefined): Rating | null {
  if (value == null) return null;
  const { good, poor } = VITALS[key];
  return value <= good ? "good" : value <= poor ? "needs-improvement" : "poor";
}

export interface VitalsInput {
  lcpMs: number | null;
  cls: number | null;
  inpMs: number | null;
  tbtMs: number | null;
}

export interface Verdict {
  pass: boolean;
  /** The metrics that are not good, e.g. ["LCP 3.1 s", "TBT 420 ms"]. */
  failing: string[];
  /** INP or TBT, whichever decided responsiveness. */
  responsiveness: "inpMs" | "tbtMs";
}

const show = (key: VitalKey, v: number) => (key === "cls" ? String(v) : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);

/** Null when LCP, CLS or the responsiveness metric is missing. */
export function vitalsVerdict(r: VitalsInput): Verdict | null {
  const responsiveness = r.inpMs != null ? "inpMs" : "tbtMs";
  const keys: VitalKey[] = ["lcpMs", "cls", responsiveness];
  if (keys.some((k) => r[k] == null)) return null;
  const failing = keys.filter((k) => rate(k, r[k]) !== "good").map((k) => `${VITALS[k].label} ${show(k, r[k]!)}`);
  return { pass: failing.length === 0, failing, responsiveness };
}
