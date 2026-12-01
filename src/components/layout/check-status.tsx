import Link from "next/link";
import { db } from "@/lib/db";
import { LocalTime } from "@/components/layout/local-time";

/** Allowance before a scheduled check counts as late: the worker polls every minute, GitHub Actions can start ~30 min late. */
const LATE_AFTER_MS = 45 * 60_000;

/**
 * "Last checked … · Next check …" for the active website, shown in the top bar.
 * A check is late when the next scheduled time has passed with nothing queued or running,
 * which almost always means no worker is running (see docs/DEPLOYMENT.md, section 5).
 */
export async function CheckStatus({ websiteId, paused }: { websiteId: string; paused: boolean }) {
  const [lastDone, current, config] = await Promise.all([
    db.monitoringRun.findFirst({
      where: { websiteId, status: { in: ["COMPLETED", "PARTIAL", "FAILED"] }, finishedAt: { not: null } },
      orderBy: { finishedAt: "desc" },
      select: { number: true, status: true, finishedAt: true },
    }),
    db.monitoringRun.findFirst({
      where: { websiteId, status: { in: ["QUEUED", "RUNNING"] } },
      orderBy: { createdAt: "desc" },
      select: { number: true, status: true, createdAt: true },
    }),
    db.websiteConfiguration.findUnique({ where: { websiteId }, select: { crawlFrequencyMinutes: true } }),
  ]);
  // Same rule as the scheduler (src/server/engine/queue.ts): due one interval after the last run was created.
  const lastStarted = await db.monitoringRun.findFirst({
    where: { websiteId, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  const frequencyMs = (config?.crawlFrequencyMinutes ?? 240) * 60_000;
  const nextAt = lastStarted ? new Date(lastStarted.createdAt.getTime() + frequencyMs) : null;
  const late = !paused && !current && nextAt != null && Date.now() - nextAt.getTime() > LATE_AFTER_MS;
  // The worker picks up queued runs within a minute; one still waiting after 5 minutes has no worker to run it.
  const stuck = current?.status === "QUEUED" && Date.now() - current.createdAt.getTime() > 5 * 60_000;

  return (
    <div className="hidden items-center gap-2 text-xs text-muted-foreground md:flex">
      <span className={late || stuck ? "text-warning" : undefined}>
        {lastDone ? (
          <>
            Last checked{" "}
            <Link href={`/history/${lastDone.number}`} className="font-medium text-foreground hover:underline" title={`Run #${lastDone.number}`}>
              <LocalTime value={lastDone.finishedAt} mode="relative" />
            </Link>
            {lastDone.status === "FAILED" && <span className="text-destructive"> (failed)</span>}
          </>
        ) : (
          "Not checked yet"
        )}
      </span>
      <span aria-hidden="true">·</span>
      {paused ? (
        <span>Monitoring paused</span>
      ) : stuck && current ? (
        <Link
          href={`/history/${current.number}`}
          className="rounded bg-warning-soft px-1.5 py-0.5 font-medium text-warning hover:underline"
          title="Queued checks start within a minute when a worker is running. See docs/DEPLOYMENT.md, section 5."
        >
          Check queued <LocalTime value={current.createdAt} mode="relative" />, worker not running?
        </Link>
      ) : current ? (
        <Link href={`/history/${current.number}`} className="font-medium text-foreground hover:underline">
          {current.status === "RUNNING" ? "Checking now…" : "Check queued"}
        </Link>
      ) : late ? (
        <span className="rounded bg-warning-soft px-1.5 py-0.5 font-medium text-warning" title="The next check is overdue. Is the worker running? See docs/DEPLOYMENT.md, section 5.">
          Next check overdue, worker not running?
        </span>
      ) : nextAt ? (
        <span>
          Next check <LocalTime value={nextAt} mode="relative" />
        </span>
      ) : (
        <span>Next check when the worker starts</span>
      )}
    </div>
  );
}
