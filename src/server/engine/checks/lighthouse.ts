/**
 * Lighthouse run by the worker itself, in a headless Chrome on the machine
 * running it (GitHub Actions runners ship Google Chrome). Used when no
 * PAGESPEED_API_KEY is set. Mobile or desktop settings, as PageSpeed Insights, but the
 * numbers come from this machine and there is no real-user (field) data, so INP
 * stays empty.
 *
 * Lighthouse is loaded only when this runs, so the dashboard never bundles it.
 *
 * A site behind bot protection (Cloudflare) may refuse it. Its owner can let the
 * monitor in: set PAGESPEED_MONITOR_HEADER to a secret and add a firewall rule on
 * the site that skips bot protection when the x-edstellar-monitor header equals it.
 */
import { parsePageSpeed, type PageSpeedResult, type Strategy } from "./pagespeed";

const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

export interface LocalLighthouse {
  run(url: string, strategy: Strategy): Promise<PageSpeedResult>;
  close(): Promise<void>;
}

/** Starts one headless Chrome for a run's pages; call close() when done. */
export const MONITOR_HEADER = "x-edstellar-monitor";

export async function startLighthouse(secret = process.env.PAGESPEED_MONITOR_HEADER?.trim()): Promise<LocalLighthouse> {
  const [{ default: lighthouse, desktopConfig }, { launch }] = await Promise.all([import("lighthouse"), import("chrome-launcher")]);
  const chrome = await launch({
    chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    logLevel: "silent",
  });
  return {
    async run(url, strategy) {
      const flags = { port: chrome.port, output: "json" as const, logLevel: "error" as const, onlyCategories: CATEGORIES, maxWaitForLoad: 60_000, extraHeaders: secret ? { [MONITOR_HEADER]: secret } : undefined };
      const result = await lighthouse(url, flags, strategy === "desktop" ? desktopConfig : undefined);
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
