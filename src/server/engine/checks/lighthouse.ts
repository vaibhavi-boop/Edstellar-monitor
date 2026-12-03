/**
 * Lighthouse run by the worker itself, in a headless Chrome on the machine
 * running it (GitHub Actions runners ship Google Chrome). Used when no
 * PAGESPEED_API_KEY is set. Mobile settings, like PageSpeed Insights, but the
 * numbers come from this machine and there is no real-user (field) data, so INP
 * stays empty.
 *
 * Lighthouse is loaded only when this runs, so the dashboard never bundles it.
 */
import { parsePageSpeed, type PageSpeedResult } from "./pagespeed";

const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

export interface LocalLighthouse {
  run(url: string): Promise<PageSpeedResult>;
  close(): Promise<void>;
}

/** Starts one headless Chrome for a run's pages; call close() when done. */
export async function startLighthouse(): Promise<LocalLighthouse> {
  const [{ default: lighthouse }, { launch }] = await Promise.all([import("lighthouse"), import("chrome-launcher")]);
  const chrome = await launch({
    chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    logLevel: "silent",
  });
  return {
    async run(url) {
      const result = await lighthouse(url, { port: chrome.port, output: "json", logLevel: "error", onlyCategories: CATEGORIES, maxWaitForLoad: 60_000 });
      const lhr = result?.lhr;
      if (!lhr) throw new Error("Lighthouse returned no report");
      if (lhr.runtimeError) throw new Error(`Lighthouse: ${lhr.runtimeError.message}`);
      return { ...parsePageSpeed({ lighthouseResult: lhr }), inpMs: null };
    },
    async close() {
      chrome.kill();
    },
  };
}
