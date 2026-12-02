"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/action-state";
import { audit } from "@/server/audit";
import { authorize, ForbiddenError } from "@/server/auth/session";
import { classifyOutcome, defaultFetchPolicy, fetchWithRetry } from "@/server/engine/http";
import { clientIpHash } from "@/server/request";
import { DEFAULT_USER_AGENT } from "@/server/websites/defaults";

/**
 * Editors set the thank-you page for the pages where a form does not reveal
 * one (e.g. /thank-you/contact-us). It is checked right away, and on every run.
 */
export async function setFallbackThankYou(formId: string, _prev: ActionState, data: FormData): Promise<ActionState> {
  try {
    const user = await authorize("EDITOR");
    const form = await db.form.findUnique({
      where: { id: formId },
      select: { id: true, name: true, kind: true, fallbackThankYouUrl: true, website: { select: { id: true, url: true, configuration: { select: { userAgent: true, requestTimeoutMs: true } } } } },
    });
    if (!form) return { ok: false, message: "This form no longer exists." };
    if (form.kind === "SEARCH") return { ok: false, message: "Search forms have no thank-you page." };

    const raw = String(data.get("url") ?? "").trim();
    let url: string | null = null;
    if (raw) {
      try {
        const parsed = new URL(raw, form.website.url);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("protocol");
        url = parsed.href;
      } catch {
        return { ok: false, fieldErrors: { url: ["Enter a path such as /thank-you/contact-us, or a full https:// URL"] }, values: { url: raw } };
      }
      if (url.length > 2000) return { ok: false, fieldErrors: { url: ["At most 2,000 characters"] }, values: { url: raw } };
    }

    await db.form.update({ where: { id: form.id }, data: { fallbackThankYouUrl: url } });
    await audit({
      actorId: user.id,
      action: "form.thank_you_set",
      entityType: "Form",
      entityId: form.id,
      metadata: { name: form.name, from: form.fallbackThankYouUrl, to: url },
      ipHash: await clientIpHash(),
    });

    let message = url ? "Thank-you page saved." : "Thank-you page cleared.";
    if (url) {
      try {
        const cfg = form.website.configuration;
        const policy = defaultFetchPolicy({ userAgent: cfg?.userAgent ?? DEFAULT_USER_AGENT, timeoutMs: cfg?.requestTimeoutMs ?? 15_000 });
        const outcome = await fetchWithRetry(url, policy, () => false, { retries: 1 });
        const r = classifyOutcome(outcome, new URL(url));
        const statusCode = outcome.ok ? outcome.response.status : r.statusCode;
        const row = { statusCode, availability: r.availability, finalUrl: r.finalUrl, errorMessage: r.errorMessage, checkedAt: new Date() };
        await db.thankYouPage.upsert({
          where: { websiteId_url: { websiteId: form.website.id, url } },
          create: { websiteId: form.website.id, url, ...row },
          update: row,
        });
        message += r.availability === "UP" || r.availability === "REDIRECT" ? ` It loads (HTTP ${statusCode}).` : ` Warning: it ${statusCode ? `returns HTTP ${statusCode}` : `does not load (${r.errorMessage})`}.`;
      } catch (error) {
        console.error(error);
        message += " It will be checked during the next monitoring run.";
      }
    }
    revalidatePath(`/forms/${form.id}`);
    revalidatePath("/forms");
    return { ok: true, message };
  } catch (error) {
    if (error instanceof ForbiddenError) return { ok: false, message: error.message };
    console.error(error);
    return { ok: false, message: "Something went wrong while saving. Try again." };
  }
}
