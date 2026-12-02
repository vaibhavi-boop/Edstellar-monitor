import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, SearchX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/layout/empty-state";
import { LocalTime } from "@/components/layout/local-time";
import { PageHeader } from "@/components/layout/page-header";
import { Pager } from "@/components/layout/pager";
import { ThankYouFallbackForm } from "@/components/forms/thank-you-form";
import { ThankYouStatus, urlPath } from "@/components/forms/thank-you-status";
import { choice, pageNumber, param } from "@/lib/search-params";
import { cn, formatNumber } from "@/lib/utils";
import { hasRole } from "@/server/auth/roles";
import { requireUser } from "@/server/auth/session";
import { FORM_PAGE_SIZE, FORM_STATUS, getForm, PLACEMENT_FILTERS, type PlacementFilter } from "@/server/forms/queries";

export const metadata = { title: "Form" };

const SOURCE_LABELS: Record<string, string> = { "page-data": "from the page", "hidden-field": "from a hidden field" };

export default async function FormPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const filter = choice<PlacementFilter>(param(sp, "filter"), PLACEMENT_FILTERS, "all");
  const q = (param(sp, "q") ?? "").trim().slice(0, 200);
  const pageNo = pageNumber(param(sp, "page"));
  const data = await getForm(id, filter, q, pageNo);
  if (!data) notFound();
  const { form, placements, total, counts, checks } = data;
  const status = FORM_STATUS[form.status];
  const isLead = form.kind === "LEAD";
  const query = (changes: { filter?: PlacementFilter; page?: number }) => {
    const p = new URLSearchParams();
    const f = changes.filter ?? filter;
    if (f !== "all") p.set("filter", f);
    if (q) p.set("q", q);
    if ((changes.page ?? 1) > 1) p.set("page", String(changes.page));
    const s = p.toString();
    return `/forms/${form.id}${s ? `?${s}` : ""}`;
  };
  const fallbackCheck = form.fallbackThankYouUrl ? checks.get(form.fallbackThankYouUrl) : undefined;

  return (
    <>
      <Link href="/forms" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Forms
      </Link>
      <PageHeader
        title={form.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>{status.hint}</span>
          </span>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {isLead && (
            <Card>
              <CardHeader>
                <CardTitle>Thank-you pages</CardTitle>
                <CardDescription>Where visitors land after submitting this form, checked on every run.</CardDescription>
              </CardHeader>
              {form.thankYou.length === 0 && form.unknownPages === 0 ? (
                <EmptyState title="No pages carry this form right now" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Thank-you page</TableHead>
                      <TableHead className="text-right">Pages</TableHead>
                      <TableHead>HTTP</TableHead>
                      <TableHead>Checked</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {form.thankYou.map((t) => (
                      <TableRow key={t.url}>
                        <TableCell className="max-w-[min(50ch,50vw)]">
                          <a href={t.url} target="_blank" rel="noreferrer" className="block truncate font-mono text-[13px] hover:text-primary" title={t.url}>{urlPath(t.url)}</a>
                          {t.source === "fallback" && <span className="text-xs text-muted-foreground">set by an editor for pages that do not show one</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(t.pages)}</TableCell>
                        <TableCell><ThankYouStatus use={t} /></TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{t.checkedAt ? <LocalTime value={t.checkedAt} mode="relative" /> : "—"}</TableCell>
                      </TableRow>
                    ))}
                    {form.unknownPages > 0 && (
                      <TableRow>
                        <TableCell className="text-warning">Unknown: the page does not show where the form leads</TableCell>
                        <TableCell className="text-right tabular-nums">{formatNumber(form.unknownPages)}</TableCell>
                        <TableCell colSpan={2} className="text-muted-foreground">Set it under “Thank-you page when not shown”</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              )}
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Pages with this form</CardTitle>
              <CardDescription>{formatNumber(form.pages)} page(s) in the latest runs.</CardDescription>
            </CardHeader>
            {isLead && (
              <nav className="flex flex-wrap gap-1 border-b px-3 pt-2" aria-label="Filters">
                {(Object.keys(PLACEMENT_FILTERS) as PlacementFilter[]).map((f) => (
                  <Link
                    key={f}
                    href={query({ filter: f })}
                    aria-current={filter === f ? "page" : undefined}
                    className={cn("-mb-px border-b-2 px-3 py-2 text-sm", filter === f ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
                  >
                    {PLACEMENT_FILTERS[f]} <span className="tabular-nums text-muted-foreground">{formatNumber(counts[f])}</span>
                  </Link>
                ))}
              </nav>
            )}
            <form action={`/forms/${form.id}`} method="get" className="flex flex-col gap-2 border-b p-4 sm:flex-row" role="search">
              {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
              <label htmlFor="q" className="sr-only">Search pages</label>
              <Input id="q" name="q" type="search" defaultValue={q} placeholder="Search page or thank-you URL" className="sm:max-w-sm" />
              <Button type="submit" variant="outline">Search</Button>
            </form>
            {placements.length === 0 ? (
              <EmptyState icon={SearchX} title={form.pages ? "No pages match" : "Not found on any page"} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Page</TableHead>
                    {isLead && <TableHead>Thank-you page</TableHead>}
                    {isLead && <TableHead>HTTP</TableHead>}
                    <TableHead>Last seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {placements.map((p) => {
                    const url = p.thankYouUrl ?? form.fallbackThankYouUrl;
                    const check = url ? checks.get(url) : undefined;
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="max-w-[min(45ch,40vw)]">
                          <a href={p.discoveredUrl.url} target="_blank" rel="noreferrer" className="block truncate font-mono text-[13px] hover:text-primary" title={p.discoveredUrl.url}>{urlPath(p.discoveredUrl.url)}</a>
                        </TableCell>
                        {isLead && (
                          <TableCell className="max-w-[min(35ch,30vw)]">
                            {url ? (
                              <>
                                <span className="block truncate font-mono text-[13px]" title={url}>{urlPath(url)}</span>
                                <span className="text-xs text-muted-foreground">{p.thankYouUrl ? SOURCE_LABELS[p.thankYouSource ?? ""] ?? "detected" : "set by an editor"}</span>
                              </>
                            ) : (
                              <span className="text-warning">Unknown</span>
                            )}
                          </TableCell>
                        )}
                        {isLead && (
                          <TableCell>{check ? <ThankYouStatus use={check} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                        )}
                        <TableCell className="whitespace-nowrap text-muted-foreground"><LocalTime value={p.lastSeenAt} mode="relative" /></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            <Pager page={pageNo} pageSize={FORM_PAGE_SIZE} total={total} href={(page) => query({ page })} />
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4 self-start">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 px-5 py-4 text-sm">
              <dt className="text-muted-foreground">Type</dt>
              <dd>{isLead ? "Enquiry / lead form" : "Site search"}</dd>
              <dt className="text-muted-foreground">Submits</dt>
              <dd className="break-all">{form.actionUrl ? <span className="font-mono text-[13px]">{form.method} {urlPath(form.actionUrl)}</span> : "With JavaScript (no action attribute)"}</dd>
              <dt className="text-muted-foreground">Fields</dt>
              <dd>{form.fields.length ? <span className="font-mono text-[13px]">{form.fields.join(", ")}</span> : "—"}</dd>
              <dt className="text-muted-foreground">First seen</dt>
              <dd><LocalTime value={form.firstSeenAt} /></dd>
              <dt className="text-muted-foreground">Last seen</dt>
              <dd><LocalTime value={form.lastSeenAt} mode="relative" /></dd>
            </dl>
          </Card>

          {isLead && (
            <Card>
              <CardHeader>
                <CardTitle>Thank-you page when not shown</CardTitle>
                <CardDescription>
                  {form.unknownPages > 0
                    ? `${formatNumber(form.unknownPages)} page(s) do not reveal where this form leads.`
                    : "Used for any page that does not reveal where this form leads."}
                  {fallbackCheck && <> Last check: <ThankYouStatus use={fallbackCheck} />.</>}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {hasRole(user.role, "EDITOR") ? (
                  <ThankYouFallbackForm formId={form.id} value={form.fallbackThankYouUrl} />
                ) : (
                  <p className="font-mono text-[13px]">{form.fallbackThankYouUrl ? urlPath(form.fallbackThankYouUrl) : "Not set"}</p>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
