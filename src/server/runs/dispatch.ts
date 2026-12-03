import "server-only";

/**
 * Starts the GitHub Actions worker (.github/workflows/monitor.yml) right away,
 * instead of waiting for GitHub's own schedule, which can start hours late or
 * skip runs. The workflow runs `npm run worker -- --due`: it queues websites that
 * are due and runs everything in the queue, including "Run now" requests.
 *
 * Needs, on the dashboard (Vercel):
 *   GITHUB_DISPATCH_TOKEN  fine-grained token for this repository with "Actions: Read and write"
 *   GITHUB_REPOSITORY      owner/name; on Vercel it defaults to the connected repository
 * Optional: GITHUB_WORKFLOW (default monitor.yml), GITHUB_REF (default main).
 * Without them nothing is dispatched and an always-on worker (--loop) is expected.
 */
export type DispatchResult = { dispatched: true } | { dispatched: false; reason: string };

function repository(): string | undefined {
  const explicit = process.env.GITHUB_REPOSITORY?.trim();
  if (explicit) return explicit;
  const owner = process.env.VERCEL_GIT_REPO_OWNER?.trim();
  const slug = process.env.VERCEL_GIT_REPO_SLUG?.trim();
  return owner && slug ? `${owner}/${slug}` : undefined;
}

export function dispatchConfigured(): boolean {
  return Boolean(process.env.GITHUB_DISPATCH_TOKEN?.trim() && repository());
}

export async function dispatchWorker(): Promise<DispatchResult> {
  const token = process.env.GITHUB_DISPATCH_TOKEN?.trim();
  const repo = repository();
  if (!token || !repo) return { dispatched: false, reason: "GitHub dispatch is not configured" };
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { dispatched: false, reason: "GITHUB_REPOSITORY must look like owner/name" };
  const workflow = process.env.GITHUB_WORKFLOW?.trim() || "monitor.yml";
  const ref = process.env.GITHUB_REF?.trim() || "main";
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
        "user-agent": "edstellar-monitor",
      },
      // An empty website makes the worker run the queue (--due); the form's default would scan one website directly.
      body: JSON.stringify({ ref, inputs: { website: "" } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 204 || res.ok) return { dispatched: true };
    const detail = res.status === 401 ? "the token is invalid or expired" : res.status === 403 || res.status === 404 ? "the token cannot start workflows in this repository" : `GitHub answered ${res.status}`;
    console.error(`Worker dispatch failed: ${detail}`);
    return { dispatched: false, reason: detail };
  } catch (error) {
    console.error("Worker dispatch failed", error);
    return { dispatched: false, reason: "GitHub could not be reached" };
  }
}
