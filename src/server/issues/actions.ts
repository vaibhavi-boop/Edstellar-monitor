"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/action-state";
import { audit } from "@/server/audit";
import { authorize, ForbiddenError } from "@/server/auth/session";
import { clientIpHash } from "@/server/request";
import { fieldErrors } from "@/server/websites/schema";
import { getActiveWebsite } from "@/server/websites/queries";
import { ISSUE_STATUS_LABELS, issueWhere, parseIssueFilters } from "@/server/issues/queries";
import { formatNumber } from "@/lib/utils";
import type { Prisma } from "@/generated/prisma/client";

const statusChangeSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "IGNORED"], { message: "Choose a status" }),
  note: z.string().trim().max(500, "Notes can be at most 500 characters"),
});

/**
 * Editors and administrators move an issue through its workflow. Every change
 * is recorded on the issue (STATUS_CHANGED occurrence) and in the audit log.
 * A manually resolved issue that is detected again is reopened by the next run.
 */
export async function changeIssueStatus(issueId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await authorize("EDITOR");
    const parsed = statusChangeSchema.safeParse({ status: form.get("status"), note: form.get("note") ?? "" });
    if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };
    const { status, note } = parsed.data;

    const issue = await db.issue.findUnique({ where: { id: issueId }, select: { id: true, number: true, status: true, websiteId: true } });
    if (!issue) return { ok: false, message: "This issue no longer exists." };
    if (issue.status === status && !note) return { ok: false, message: "The issue already has this status. Add a note to record a comment." };

    const now = new Date();
    await db.$transaction([
      db.issue.update({
        where: { id: issue.id },
        data: { status, resolvedAt: status === "RESOLVED" ? now : status === issue.status ? undefined : null },
      }),
      db.issueOccurrence.create({
        data: { issueId: issue.id, kind: "STATUS_CHANGED", fromStatus: issue.status, toStatus: status, note: note || null, actorId: user.id, createdAt: now },
      }),
    ]);
    await audit({
      actorId: user.id,
      action: "issue.status_changed",
      entityType: "Issue",
      entityId: issue.id,
      metadata: { number: issue.number, from: issue.status, to: status },
      ipHash: await clientIpHash(),
    });
    revalidatePath(`/issues/${issue.number}`);
    revalidatePath("/issues");
    return { ok: true, message: issue.status === status ? "Note added." : "Status updated." };
  } catch (error) {
    if (error instanceof ForbiddenError) return { ok: false, message: error.message };
    console.error(error);
    return { ok: false, message: "Something went wrong while saving. Try again." };
  }
}

/** Most issues one bulk change may touch, so a single request stays well inside a serverless time limit. */
const BULK_LIMIT = 2000;

const bulkSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "IGNORED"], { message: "Choose a status" }),
  note: z.string().trim().min(3, "Give a reason (at least 3 characters); it is saved on every selected issue").max(500, "Reasons can be at most 500 characters"),
});

/**
 * Changes the status of many issues at once with one shared reason. The issues
 * are either the ticked rows (`ids`) or, with `scope=matching`, every issue that
 * matches the list filters in `filters` (the list page's query string). Only
 * issues of the active website are touched; issues already in the target status
 * are skipped. Each changed issue gets its own STATUS_CHANGED history entry.
 */
export async function bulkChangeIssueStatus(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await authorize("EDITOR");
    const parsed = bulkSchema.safeParse({ status: form.get("status"), note: form.get("note") ?? "" });
    if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };
    const { status, note } = parsed.data;

    const website = await getActiveWebsite();
    if (!website) return { ok: false, message: "No website is selected." };

    let where: Prisma.IssueWhereInput;
    if (form.get("scope") === "matching") {
      const params = Object.fromEntries(new URLSearchParams(String(form.get("filters") ?? "")));
      where = issueWhere(website.id, parseIssueFilters(params));
    } else {
      const ids = form.getAll("ids").map(String).filter((id) => /^[a-z0-9]{10,40}$/i.test(id));
      if (ids.length === 0) return { ok: false, message: "Tick at least one issue first." };
      where = { websiteId: website.id, id: { in: ids.slice(0, BULK_LIMIT) } };
    }

    const issues = await db.issue.findMany({
      where: { AND: [where, { status: { not: status } }] },
      select: { id: true, number: true, status: true },
      orderBy: { number: "asc" },
      take: BULK_LIMIT + 1,
    });
    if (issues.length === 0) return { ok: false, message: "All selected issues already have this status." };
    if (issues.length > BULK_LIMIT) {
      return { ok: false, message: `That is more than ${formatNumber(BULK_LIMIT)} issues. Narrow the filters (for example by type) and run it in parts.` };
    }

    const now = new Date();
    const ids = issues.map((i) => i.id);
    await db.$transaction([
      db.issue.updateMany({ where: { id: { in: ids } }, data: { status, resolvedAt: status === "RESOLVED" ? now : null } }),
      db.issueOccurrence.createMany({
        data: issues.map((i) => ({ issueId: i.id, kind: "STATUS_CHANGED" as const, fromStatus: i.status, toStatus: status, note, actorId: user.id, createdAt: now })),
      }),
    ]);
    await audit({
      actorId: user.id,
      action: "issue.bulk_status_changed",
      entityType: "Website",
      entityId: website.id,
      metadata: { count: issues.length, to: status, note, numbers: issues.slice(0, 100).map((i) => i.number) },
      ipHash: await clientIpHash(),
    });
    revalidatePath("/issues");
    return { ok: true, message: `${formatNumber(issues.length)} issue${issues.length === 1 ? "" : "s"} marked ${ISSUE_STATUS_LABELS[status].toLowerCase()}.` };
  } catch (error) {
    if (error instanceof ForbiddenError) return { ok: false, message: error.message };
    console.error(error);
    return { ok: false, message: "Something went wrong while saving. Try again." };
  }
}
