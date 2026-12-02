import Link from "next/link";
import { ClipboardList, Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatTile } from "@/components/dashboard/stat-tile";
import { EmptyState } from "@/components/layout/empty-state";
import { LocalTime } from "@/components/layout/local-time";
import { PageHeader } from "@/components/layout/page-header";
import { ThankYouStatus, urlPath as path } from "@/components/forms/thank-you-status";
import { navItem } from "@/lib/navigation";
import { formatNumber } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { FORM_STATUS, listForms } from "@/server/forms/queries";
import { getActiveWebsite } from "@/server/websites/queries";

const item = navItem("/forms");
export const metadata = { title: item.label };

export default async function FormsPage() {
  await requireUser();
  const website = await getActiveWebsite();
  if (!website) {
    return (
      <>
        <PageHeader title={item.label} description={item.description} />
        <Card><EmptyState icon={Globe} title="No website is set up yet" /></Card>
      </>
    );
  }
  const forms = await listForms(website.id);
  const lead = forms.filter((f) => f.kind === "LEAD");
  const brokenPages = new Set(lead.flatMap((f) => f.thankYou.filter((t) => t.availability && t.availability !== "UP" && t.availability !== "REDIRECT").map((t) => t.url)));
  const unknownPages = lead.reduce((n, f) => n + f.unknownPages, 0);
  const placements = lead.reduce((n, f) => n + f.pages, 0);

  return (
    <>
      <PageHeader title={item.label} description={item.description} />

      <Card className="mb-4">
        <div className="overflow-hidden rounded-lg">
          <dl className="-mb-px -mr-px grid grid-cols-2 sm:grid-cols-4 [&>*]:border-b [&>*]:border-r">
            <StatTile label="Forms" value={formatNumber(lead.length)} hint="Enquiry, download and sign-up forms" />
            <StatTile label="Form placements" value={formatNumber(placements)} hint="Pages × forms" />
            <StatTile label="Broken thank-you pages" value={formatNumber(brokenPages.size)} tone="danger" />
            <StatTile label="Pages without a known thank-you page" value={formatNumber(unknownPages)} tone="warning" />
          </dl>
        </div>
      </Card>

      <Card>
        {forms.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No forms found yet">
            Forms show up here after the next monitoring run checks the website&apos;s pages.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Form</TableHead>
                <TableHead className="text-right">Pages</TableHead>
                <TableHead>Thank-you page</TableHead>
                <TableHead>HTTP</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {forms.map((f) => {
                const s = FORM_STATUS[f.status];
                const main = f.thankYou[0];
                return (
                  <TableRow key={f.id}>
                    <TableCell>
                      <Link href={`/forms/${f.id}`} className="font-medium hover:text-primary">{f.name}</Link>
                      <span className="block text-xs text-muted-foreground">
                        {f.kind === "SEARCH" ? `Search${f.actionUrl ? ` → ${path(f.actionUrl)}` : ""}` : `${f.fields.length} field${f.fields.length === 1 ? "" : "s"}`}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(f.pages)}</TableCell>
                    <TableCell className="max-w-[min(40ch,40vw)]">
                      {f.kind === "SEARCH" ? (
                        <span className="text-muted-foreground">—</span>
                      ) : main ? (
                        <>
                          <span className="block truncate font-mono text-[13px]" title={main.url}>{path(main.url)}</span>
                          {(f.thankYou.length > 1 || f.unknownPages > 0) && (
                            <span className="block text-xs text-muted-foreground">
                              {f.thankYou.length > 1 && `+${f.thankYou.length - 1} more`}
                              {f.thankYou.length > 1 && f.unknownPages > 0 && " · "}
                              {f.unknownPages > 0 && `${formatNumber(f.unknownPages)} page(s) unknown`}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">{f.pages ? "Not found on the page" : "—"}</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {f.kind === "LEAD" && main ? (
                        f.thankYou.length > 1 ? (
                          <span className="text-[13px]">
                            {f.thankYou.filter((t) => t.availability === "UP" || t.availability === "REDIRECT").length}/{f.thankYou.length} load
                          </span>
                        ) : (
                          <ThankYouStatus use={main} />
                        )
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell><Badge tone={s.tone} title={s.hint}>{s.label}</Badge></TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground"><LocalTime value={f.lastSeenAt} mode="relative" /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <p className="mt-3 text-[13px] text-muted-foreground">
        Forms are never submitted: each run finds the forms on every page and opens their thank-you pages to make sure they load.
      </p>
    </>
  );
}
