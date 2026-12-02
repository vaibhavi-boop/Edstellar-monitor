import type { PrismaClient } from "@/generated/prisma/client";
import type { Availability, ScanType } from "@/generated/prisma/enums";
import type { DetectedIssue, PageRecord } from "./detect";
import { chunk, stage } from "./findings";
import { classifyOutcome, fetchWithRetry, type FetchPolicy } from "./http";
import type { FormInfo } from "./html";

/**
 * Forms stage of a run: records which pages carry which form (by name), then
 * checks every thank-you page the forms send visitors to. Thank-you pages are
 * fetched with GET; forms are never submitted, so no test leads are created.
 * A thank-you page that does not load raises a form.thank_you_broken issue.
 */

export interface FormsContext {
  db: PrismaClient;
  websiteId: string;
  runId: string;
  scanType: ScanType;
  /** Crawl finished without hitting the URL limit or being cancelled. */
  complete: boolean;
  startedAt: Date;
  pages: Map<string, PageRecord>;
  discoveredIds: Map<string, string>;
  policy: FetchPolicy;
  retries: number;
  signal?: AbortSignal;
  log: (message: string) => void;
}

export interface FormsResult {
  detected: DetectedIssue[];
  checkedKeys: string[];
  evaluated: string[];
  summary: { forms: number; placements: number; thankYouPages: number; brokenThankYouPages: number };
}

const MAX_THANK_YOU_CHECKS = 200;
export const WORKING: readonly Availability[] = ["UP", "REDIRECT"];

/** Stable identity of a form across pages and runs. */
export function formKey(form: Pick<FormInfo, "kind" | "name" | "action" | "fields">): string {
  if (form.name) return `${form.kind}:${form.name.toLowerCase()}`;
  const action = form.action ? new URL(form.action).pathname : "js";
  return `${form.kind}:${action}|${[...form.fields].sort().join(",")}`.slice(0, 500);
}

export function formDisplayName(form: Pick<FormInfo, "kind" | "name" | "action" | "fields">): string {
  if (form.kind === "SEARCH") return form.name ? (/search/i.test(form.name) ? form.name : `${form.name} search`) : "Search form";
  if (form.name) return form.name;
  if (form.action) return `Form posting to ${new URL(form.action).pathname}`;
  return form.fields.length ? `Unnamed form (${form.fields.slice(0, 4).join(", ")})` : "Unnamed form";
}

interface Seen {
  name: string;
  kind: FormInfo["kind"];
  method: string;
  action: string | null;
  fields: Set<string>;
  placements: Map<string, { thankYouUrl: string | null; thankYouSource: string | null }>;
}

export async function processForms(ctx: FormsContext): Promise<FormsResult> {
  const { db } = ctx;
  return stage(db, ctx.runId, "FORMS", async () => {
    // ── Which page has which form ──
    const seen = new Map<string, Seen>();
    const analysedIds: string[] = [];
    for (const page of ctx.pages.values()) {
      const discoveredUrlId = ctx.discoveredIds.get(page.normalized);
      if (!page.analysis || !discoveredUrlId || page.availability !== "UP") continue;
      analysedIds.push(discoveredUrlId);
      for (const f of page.analysis.forms ?? []) {
        const key = formKey(f);
        let entry = seen.get(key);
        if (!entry) {
          entry = { name: formDisplayName(f), kind: f.kind, method: f.method, action: f.action, fields: new Set(), placements: new Map() };
          seen.set(key, entry);
        }
        for (const field of f.fields) if (entry.fields.size < 60) entry.fields.add(field);
        const existing = entry.placements.get(discoveredUrlId);
        if (!existing || (!existing.thankYouUrl && f.thankYouUrl)) {
          entry.placements.set(discoveredUrlId, { thankYouUrl: f.thankYouUrl, thankYouSource: f.thankYouSource });
        }
      }
    }

    const now = new Date();
    const formIds = new Map<string, string>();
    for (const [key, f] of seen) {
      const data = { name: f.name, kind: f.kind, method: f.method, actionUrl: f.action, fields: [...f.fields], lastSeenAt: now };
      const row = await db.form.upsert({
        where: { websiteId_key: { websiteId: ctx.websiteId, key } },
        create: { websiteId: ctx.websiteId, key, firstSeenAt: now, ...data },
        update: data,
        select: { id: true },
      });
      formIds.set(key, row.id);
    }

    // Placements: create the new ones, then refresh the rest grouped by thank-you page
    // (a few updateMany calls instead of one update per page).
    const existing = await db.formPlacement.findMany({
      where: { form: { websiteId: ctx.websiteId } },
      select: { id: true, formId: true, discoveredUrlId: true },
    });
    const existingIds = new Map(existing.map((p) => [`${p.formId}|${p.discoveredUrlId}`, p.id]));
    const toCreate: Array<{ formId: string; discoveredUrlId: string; thankYouUrl: string | null; thankYouSource: string | null }> = [];
    const toRefresh = new Map<string, { thankYouUrl: string | null; thankYouSource: string | null; ids: string[] }>();
    let placements = 0;
    for (const [key, f] of seen) {
      const formId = formIds.get(key)!;
      for (const [discoveredUrlId, p] of f.placements) {
        placements++;
        const id = existingIds.get(`${formId}|${discoveredUrlId}`);
        if (!id) {
          toCreate.push({ formId, discoveredUrlId, ...p });
          continue;
        }
        const group = `${p.thankYouUrl ?? ""}\n${p.thankYouSource ?? ""}`;
        const g = toRefresh.get(group) ?? { ...p, ids: [] };
        g.ids.push(id);
        toRefresh.set(group, g);
      }
    }
    for (const batch of chunk(toCreate, 1000)) {
      await db.formPlacement.createMany({ data: batch.map((p) => ({ ...p, firstSeenAt: now, lastSeenAt: now })), skipDuplicates: true });
    }
    for (const g of toRefresh.values()) {
      for (const ids of chunk(g.ids, 1000)) {
        await db.formPlacement.updateMany({ where: { id: { in: ids } }, data: { thankYouUrl: g.thankYouUrl, thankYouSource: g.thankYouSource, lastSeenAt: now } });
      }
    }
    // Forget placements that are gone: all stale ones after a complete full scan,
    // otherwise only on pages analysed in this run.
    if (ctx.scanType === "FULL" && ctx.complete) {
      await db.formPlacement.deleteMany({ where: { form: { websiteId: ctx.websiteId }, lastSeenAt: { lt: ctx.startedAt } } });
    } else {
      for (const ids of chunk(analysedIds, 1000)) {
        await db.formPlacement.deleteMany({ where: { form: { websiteId: ctx.websiteId }, discoveredUrlId: { in: ids }, lastSeenAt: { lt: ctx.startedAt } } });
      }
    }

    // ── Thank-you pages ──
    // Every page's own thank-you URL, plus the editor-set fallback of forms that have pages without one.
    const [byUrl, withoutOwn] = await Promise.all([
      db.formPlacement.groupBy({
        by: ["thankYouUrl", "formId"],
        where: { form: { websiteId: ctx.websiteId, kind: "LEAD" }, thankYouUrl: { not: null } },
        _count: { _all: true },
      }),
      db.form.findMany({
        where: { websiteId: ctx.websiteId, kind: "LEAD", fallbackThankYouUrl: { not: null }, placements: { some: { thankYouUrl: null } } },
        select: { id: true, fallbackThankYouUrl: true, _count: { select: { placements: { where: { thankYouUrl: null } } } } },
      }),
    ]);
    const formNames = new Map((await db.form.findMany({ where: { websiteId: ctx.websiteId }, select: { id: true, name: true } })).map((f) => [f.id, f.name]));
    const usage = new Map<string, { forms: Set<string>; pages: number }>();
    const use = (url: string, formId: string, pages: number) => {
      const u = usage.get(url) ?? { forms: new Set(), pages: 0 };
      u.forms.add(formNames.get(formId) ?? "a form");
      u.pages += pages;
      usage.set(url, u);
    };
    for (const g of byUrl) use(g.thankYouUrl!, g.formId, g._count._all);
    for (const f of withoutOwn) use(f.fallbackThankYouUrl!, f.id, f._count.placements);

    const urls = [...usage.keys()].sort().slice(0, MAX_THANK_YOU_CHECKS);
    if (usage.size > MAX_THANK_YOU_CHECKS) ctx.log(`Forms: ${usage.size} thank-you pages; only the first ${MAX_THANK_YOU_CHECKS} were checked`);
    const detected: DetectedIssue[] = [];
    const checkedKeys: string[] = [];
    let broken = 0;
    for (const url of urls) {
      if (ctx.signal?.aborted) break;
      const outcome = await fetchWithRetry(url, ctx.policy, () => false, { retries: ctx.retries, signal: ctx.signal });
      const r = classifyOutcome(outcome, new URL(url));
      const finalStatus = outcome.ok ? outcome.response.status : r.statusCode;
      const data = { statusCode: finalStatus, availability: r.availability, finalUrl: r.finalUrl, errorMessage: r.errorMessage, checkedAt: new Date() };
      await db.thankYouPage.upsert({
        where: { websiteId_url: { websiteId: ctx.websiteId, url } },
        create: { websiteId: ctx.websiteId, url, ...data },
        update: data,
      });
      const key = `form:${url}`;
      checkedKeys.push(key);
      if (WORKING.includes(r.availability)) continue;
      broken++;
      const u = usage.get(url)!;
      const forms = [...u.forms].sort();
      const problem = finalStatus ? `returns HTTP ${finalStatus}` : `does not load (${r.errorMessage ?? r.availability})`;
      detected.push({
        type: "form.thank_you_broken",
        key,
        scope: "page",
        description:
          `The thank-you page ${new URL(url).pathname} ${problem}. Visitors who submit ${forms.map((n) => `“${n}”`).join(", ")} ` +
          `on ${u.pages} page(s) are sent there after a successful submission.`,
        affectedUrl: url,
        httpStatus: finalStatus,
        details: { page: key, forms, pages: u.pages },
      });
    }
    await db.thankYouPage.deleteMany({ where: { websiteId: ctx.websiteId, url: { notIn: [...usage.keys()] } } });

    const lead = [...seen.values()].filter((f) => f.kind === "LEAD").length;
    ctx.log(`Forms: ${seen.size} form(s) (${lead} enquiry/lead) on ${placements} page placement(s); ${urls.length} thank-you page(s) checked, ${broken} broken`);
    return {
      result: {
        detected,
        checkedKeys,
        evaluated: ["form."],
        summary: { forms: seen.size, placements, thankYouPages: urls.length, brokenThankYouPages: broken },
      },
      processed: placements,
    };
  });
}
