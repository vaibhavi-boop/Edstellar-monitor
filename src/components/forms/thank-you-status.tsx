import type { Availability } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";

export const urlPath = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";

export function ThankYouStatus({ use }: { use: { statusCode: number | null; availability: Availability | null; checkedAt: Date | null; errorMessage: string | null } }) {
  if (!use.checkedAt) return <span className="text-muted-foreground">not checked</span>;
  const ok = use.availability === "UP" || use.availability === "REDIRECT";
  return (
    <span className={cn("font-mono text-[13px]", ok ? "text-success" : "text-destructive")} title={use.errorMessage ?? undefined}>
      {use.statusCode ?? "Error"}
    </span>
  );
}
