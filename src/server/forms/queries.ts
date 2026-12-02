import "server-only";
import { db } from "@/lib/db";
import type { Availability, FormKind } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";

export const FORM_PAGE_SIZE = 50;

export type FormStatus = "ok" | "broken" | "unknown" | "unchecked" | "missing" | "search";

export const FORM_STATUS: Record<FormStatus, { label: string; tone: "success" | "danger" | "warning" | "neutral"; hint: string }> = {
  ok: { label: "OK", tone: "success", hint: "On the website, and every thank-you page it leads to loads." },
  broken: { label: "Thank-you page broken", tone: "danger", hint: "At least one thank-you page this form leads to returns an error." },
  unknown: { label: "Thank-you page unknown", tone: "warning", hint: "Some pages do not reveal where the form leads. Set the thank-you page on the form's page." },
  unchecked: { label: "Not checked yet", tone: "neutral", hint: "The thank-you page is checked during the next monitoring run." },
  missing: { label: "Not found", tone: "warning", hint: "The latest runs did not find this form on any page." },
  search: { label: "Search", tone: "neutral", hint: "A site search box: it shows results instead of a thank-you page." },
};

const WORKING: readonly Availability[] = ["UP", "REDIRECT"];

export interface ThankYouUse {
  url: string;
  pages: number;
  /** "page": detected on the pages; "fallback": set by an editor for pages that do not reveal one. */
  source: "page" | "fallback";
  statusCode: number | null;
  availability: Availability | null;
  errorMessage: string | null;
  checkedAt: Date | null;
}

export interface FormSummary {
  id: string;
  name: string;
  kind: FormKind;
  method: string;
  actionUrl: string | null;
  fields: string[];
  fallbackThankYouUrl: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  pages: number;
  thankYou: ThankYouUse[];
  /** Pages with no thank-you page known (none detected and no fallback set). */
  unknownPages: number;
  status: FormStatus;
}

type FormRow = Prisma.FormGetPayload<{ include: { _count: { select: { placements: true } } } }>;
type CheckRow = { url: string; statusCode: number | null; availability: Availability | null; errorMessage: string | null; checkedAt: Date };

function summarise(form: FormRow, groups: Array<{ thankYouUrl: string | null; pages: number }>, checks: Map<string, CheckRow>): FormSummary {
  const uses = new Map<string, ThankYouUse>();
  let unknownPages = 0;
  for (const g of groups) {
    const url = g.thankYouUrl ?? form.fallbackThankYouUrl;
    if (!url) {
      unknownPages += g.pages;
      continue;
    }
    const source = g.thankYouUrl ? "page" : "fallback";
    const existing = uses.get(url);
    if (existing) {
      existing.pages += g.pages;
      continue;
    }
    const c = checks.get(url);
    uses.set(url, { url, pages: g.pages, source, statusCode: c?.statusCode ?? null, availability: c?.availability ?? null, errorMessage: c?.errorMessage ?? null, checkedAt: c?.checkedAt ?? null });
  }
  const thankYou = [...uses.values()].sort((a, b) => b.pages - a.pages || a.url.localeCompare(b.url));
  const pages = form._count.placements;
  let status: FormStatus;
  if (form.kind === "SEARCH") status = "search";
  else if (pages === 0) status = "missing";
  else if (thankYou.some((t) => t.availability && !WORKING.includes(t.availability))) status = "broken";
  else if (unknownPages > 0) status = "unknown";
  else if (thankYou.some((t) => !t.checkedAt)) status = "unchecked";
  else status = "ok";

  const { _count: _c, websiteId: _w, key: _k, ...rest } = form;
  return { ...rest, pages, thankYou, unknownPages, status };
}

async function checksFor(websiteId: string) {
  const rows = await db.thankYouPage.findMany({ where: { websiteId } });
  return new Map(rows.map((r) => [r.url, r]));
}

const STATUS_ORDER: FormStatus[] = ["broken", "unknown", "missing", "unchecked", "ok", "search"];

export async function listForms(websiteId: string): Promise<FormSummary[]> {
  const [forms, groups, checks] = await Promise.all([
    db.form.findMany({ where: { websiteId }, include: { _count: { select: { placements: true } } } }),
    db.formPlacement.groupBy({ by: ["formId", "thankYouUrl"], where: { form: { websiteId } }, _count: { _all: true } }),
    checksFor(websiteId),
  ]);
  const byForm = new Map<string, Array<{ thankYouUrl: string | null; pages: number }>>();
  for (const g of groups) {
    const list = byForm.get(g.formId) ?? [];
    list.push({ thankYouUrl: g.thankYouUrl, pages: g._count._all });
    byForm.set(g.formId, list);
  }
  return forms
    .map((f) => summarise(f, byForm.get(f.id) ?? [], checks))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "LEAD" ? -1 : 1) || b.pages - a.pages || STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.name.localeCompare(b.name));
}

export const PLACEMENT_FILTERS = { all: "All pages", unknown: "No thank-you page found" } as const;
export type PlacementFilter = keyof typeof PLACEMENT_FILTERS;

export async function getForm(id: string, filter: PlacementFilter, q: string, page: number) {
  const form = await db.form.findUnique({ where: { id }, include: { _count: { select: { placements: true } } } });
  if (!form) return null;
  const [groups, checks] = await Promise.all([
    db.formPlacement.groupBy({ by: ["thankYouUrl"], where: { formId: id }, _count: { _all: true } }),
    checksFor(form.websiteId),
  ]);
  const summary = summarise(form, groups.map((g) => ({ thankYouUrl: g.thankYouUrl, pages: g._count._all })), checks);

  const where: Prisma.FormPlacementWhereInput = {
    formId: id,
    ...(filter === "unknown" ? { thankYouUrl: null } : {}),
    ...(q ? { OR: [{ discoveredUrl: { url: { contains: q, mode: "insensitive" } } }, { thankYouUrl: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [total, rows] = await Promise.all([
    db.formPlacement.count({ where }),
    db.formPlacement.findMany({
      where,
      include: { discoveredUrl: { select: { url: true, lastStatusCode: true } } },
      orderBy: { discoveredUrl: { url: "asc" } },
      skip: (page - 1) * FORM_PAGE_SIZE,
      take: FORM_PAGE_SIZE,
    }),
  ]);
  const counts = { all: summary.pages, unknown: groups.find((g) => g.thankYouUrl === null)?._count._all ?? 0 };
  return { form: summary, websiteId: form.websiteId, total, counts, placements: rows, checks };
}
