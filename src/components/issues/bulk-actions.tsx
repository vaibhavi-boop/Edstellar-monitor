"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { bulkChangeIssueStatus } from "@/server/issues/actions";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { FormMessage, SubmitButton, useFormAction } from "@/components/ui/form";
import { formatNumber } from "@/lib/utils";

/**
 * Bulk status change on the issues list. The row checkboxes are rendered by the
 * server page and joined to this form with form="bulk-issues", so the table
 * stays a server component.
 */
const BULK_FORM_ID = "bulk-issues";
const ROW_SELECTOR = `input[type="checkbox"][data-bulk-row]`;

const rows = () => Array.from(document.querySelectorAll<HTMLInputElement>(ROW_SELECTOR));

/** Header checkbox: ticks or clears every row on this page. */
export function BulkSelectAll() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const sync = () => {
      const all = rows();
      const ticked = all.filter((r) => r.checked).length;
      if (!ref.current) return;
      ref.current.checked = all.length > 0 && ticked === all.length;
      ref.current.indeterminate = ticked > 0 && ticked < all.length;
    };
    sync();
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="Select every issue on this page"
      className="size-4 cursor-pointer accent-[var(--primary)]"
      onChange={(e) => {
        for (const r of rows()) r.checked = e.currentTarget.checked;
        document.dispatchEvent(new Event("change"));
      }}
    />
  );
}

export function BulkIssueBar({ total, pageCount, filters }: { total: number; pageCount: number; filters: string }) {
  const { state, onSubmit, pending } = useFormAction(bulkChangeIssueStatus);
  const [selected, setSelected] = useState(0);
  const [matching, setMatching] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const clear = useCallback(() => {
    for (const r of rows()) r.checked = false;
    setMatching(false);
    document.dispatchEvent(new Event("change"));
  }, []);

  useEffect(() => {
    const count = () => {
      const n = rows().filter((r) => r.checked).length;
      setSelected(n);
      if (n < pageCount) setMatching(false);
    };
    count();
    document.addEventListener("change", count);
    return () => document.removeEventListener("change", count);
  }, [pageCount]);

  // After a successful change, clear the selection and the reason.
  useEffect(() => {
    if (!state.ok) return;
    clear();
    formRef.current?.reset();
  }, [state, clear]);

  const count = matching ? total : selected;
  if (count === 0 && !state.message) return null;

  return (
    <form
      id={BULK_FORM_ID}
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="sticky bottom-0 z-10 flex flex-col gap-3 border-t bg-surface/95 p-4 backdrop-blur"
      aria-label="Change status of selected issues"
    >
      <input type="hidden" name="scope" value={matching ? "matching" : "ids"} />
      <input type="hidden" name="filters" value={filters} />
      <FormMessage state={state} />
      {count > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-medium">
              {formatNumber(count)} issue{count === 1 ? "" : "s"} selected{matching && " (every issue matching the filters)"}
            </span>
            {!matching && selected === pageCount && total > pageCount && (
              <button type="button" className="text-primary hover:underline" onClick={() => setMatching(true)}>
                Select all {formatNumber(total)} matching issues
              </button>
            )}
            {matching && (
              <button type="button" className="text-primary hover:underline" onClick={() => setMatching(false)}>
                Only the {formatNumber(selected)} on this page
              </button>
            )}
            <Button type="button" variant="ghost" size="sm" onClick={clear} className="ml-auto">
              <X /> Clear selection
            </Button>
          </div>
          <div className="grid gap-2 md:grid-cols-[200px_minmax(0,1fr)_auto]">
            <label htmlFor="bulk-status" className="sr-only">New status</label>
            <NativeSelect id="bulk-status" name="status" defaultValue="RESOLVED">
              <option value="RESOLVED">Close as resolved</option>
              <option value="IGNORED">Ignore (stop counting)</option>
              <option value="IN_PROGRESS">Mark in progress</option>
              <option value="OPEN">Reopen</option>
            </NativeSelect>
            <label htmlFor="bulk-note" className="sr-only">Reason</label>
            <Input
              id="bulk-note"
              name="note"
              required
              maxLength={500}
              placeholder="Reason, saved on every selected issue (e.g. Fixed in release 2.3)"
              aria-invalid={state.fieldErrors?.note ? true : undefined}
              aria-describedby={state.fieldErrors?.note ? "bulk-note-error" : undefined}
            />
            <SubmitButton pending={pending} pendingText="Saving…">
              Apply to {formatNumber(count)}
            </SubmitButton>
          </div>
          {state.fieldErrors?.note && <p id="bulk-note-error" className="text-[13px] text-destructive">{state.fieldErrors.note[0]}</p>}
          <p className="text-[13px] text-muted-foreground">Resolved issues reopen automatically if a later run finds them again. Ignored issues stay ignored.</p>
        </>
      )}
    </form>
  );
}
