"use client";
import { setFallbackThankYou } from "@/server/forms/actions";
import { Input } from "@/components/ui/input";
import { describe, Field, FormMessage, SubmitButton, useFormAction } from "@/components/ui/form";

export function ThankYouFallbackForm({ formId, value }: { formId: string; value: string | null }) {
  const { state, onSubmit, pending } = useFormAction(setFallbackThankYou.bind(null, formId));
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <FormMessage state={state} />
      <Field
        id="url"
        label="Thank-you page for pages that do not show one"
        hint="A path such as /thank-you/contact-us, or a full URL. Leave empty to clear."
        errors={state.fieldErrors?.url}
      >
        <Input {...describe("url", state)} defaultValue={state.values?.url ?? value ?? ""} placeholder="/thank-you/contact-us" className="font-mono text-[13px]" />
      </Field>
      <SubmitButton pending={pending} pendingText="Saving and checking…" className="self-start">Save</SubmitButton>
    </form>
  );
}
