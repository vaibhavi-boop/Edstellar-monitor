"use client";
import { useState, useTransition } from "react";
import { Check, Copy, KeyRound, Shuffle, UserPlus } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import { createUser, resetUserPassword, setUserActive, updateUserRole } from "@/server/users/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { describe, Field, FormMessage, SubmitButton, useFormAction } from "@/components/ui/form";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LocalTime } from "@/components/layout/local-time";

type Role = "ADMIN" | "EDITOR" | "VIEWER";
type UserRow = { id: string; name: string; email: string; role: Role; isActive: boolean; lastLoginAt: Date | null };

const ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: "ADMIN", label: "Administrator" },
  { value: "EDITOR", label: "Editor" },
  { value: "VIEWER", label: "Viewer" },
];

/** A random 16-character password with letters and digits (meets the 12-character rule). */
function generatePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let out = Array.from(bytes, (b) => chars[b % chars.length]).join("");
  if (!/\d/.test(out)) out = out.slice(0, -1) + "7";
  if (!/[a-z]/i.test(out)) out = "k" + out.slice(1);
  return out;
}

/** Ready-to-paste sign-in details (link, email, password) with a copy button. */
function LoginDetails({ name, email, password }: { name: string; email: string; password: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/login`;
  const text = `Hi ${name.split(" ")[0]}, here is your access to Edstellar Monitor.\n\nLink: ${link}\nEmail: ${email}\nPassword: ${password}\n\nPlease change the password after your first sign-in (Settings → Account).`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="rounded-lg border bg-surface-muted/50 p-4">
      <p className="mb-2 text-[13px] font-medium">Sign-in details to share</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Link</dt>
        <dd className="break-all font-mono text-[13px]">{link}</dd>
        <dt className="text-muted-foreground">Email</dt>
        <dd className="break-all font-mono text-[13px]">{email}</dd>
        <dt className="text-muted-foreground">Password</dt>
        <dd className="break-all font-mono text-[13px]">{password}</dd>
      </dl>
      <Button type="button" className="mt-3 w-full" onClick={copy}>
        {copied ? <Check /> : <Copy />} {copied ? "Copied, paste it in WhatsApp, Slack or email" : "Copy login details"}
      </Button>
      <p className="mt-2 text-xs text-muted-foreground">Send it to them directly, not in a group. The password is not shown again after you close this.</p>
    </div>
  );
}

function PasswordField({ id, label, state, hint }: { id: string; label: string; state: ActionState; hint?: string }) {
  const [value, setValue] = useState("");
  return (
    <Field id={id} label={label} hint={hint} errors={state.fieldErrors?.password}>
      <div className="flex gap-2">
        <Input
          {...describe(id, state, "password")}
          type="text"
          autoComplete="new-password"
          spellCheck={false}
          className="font-mono"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="button" variant="outline" onClick={() => setValue(generatePassword())} title="Generate a strong password">
          <Shuffle /> Generate
        </Button>
      </div>
    </Field>
  );
}

export function AddUserDialog() {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setRound((r) => r + 1); // a fresh, empty form next time
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlus /> Add user
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Add a team member</DialogTitle>
        <DialogDescription>Set a temporary password, then copy the sign-in details and send them. They can change the password from Account settings.</DialogDescription>
        <AddUserForm key={round} onDone={() => setOpen(false)} onAnother={() => setRound((r) => r + 1)} />
      </DialogContent>
    </Dialog>
  );
}

function AddUserForm({ onDone, onAnother }: { onDone: () => void; onAnother: () => void }) {
  const { state, onSubmit, pending } = useFormAction(createUser);
  const [sent, setSent] = useState({ name: "", email: "", password: "" });
  return state.ok ? (
          <div className="mt-5 flex flex-col gap-4">
            <FormMessage state={{ ok: true, message: `${sent.name} can now sign in.` }} />
            <LoginDetails {...sent} />
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={onAnother}>
                <UserPlus /> Add another
              </Button>
              <Button variant="ghost" className="flex-1" onClick={onDone}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              const f = new FormData(e.currentTarget);
              setSent({ name: String(f.get("name") ?? "").trim(), email: String(f.get("email") ?? "").trim().toLowerCase(), password: String(f.get("password") ?? "") });
              onSubmit(e);
            }}
            className="mt-5 flex flex-col gap-4"
            noValidate
          >
            <FormMessage state={state} />
            <Field id="new-name" label="Name" errors={state.fieldErrors?.name}>
              <Input {...describe("new-name", state, "name")} />
            </Field>
            <Field id="new-email" label="Email" errors={state.fieldErrors?.email}>
              <Input {...describe("new-email", state, "email")} type="email" autoComplete="off" />
            </Field>
            <Field id="new-role" label="Role" errors={state.fieldErrors?.role}>
              <NativeSelect {...describe("new-role", state, "role")} defaultValue="VIEWER">
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <PasswordField id="new-password" label="Temporary password" hint="At least 12 characters, with a letter and a number" state={state} />
            <SubmitButton pending={pending} pendingText="Adding…">
              Add user
            </SubmitButton>
          </form>
        );
}

function ResetPasswordDialog({ user }: { user: UserRow }) {
  const [round, setRound] = useState(0);
  return (
    <Dialog onOpenChange={(o) => !o && setRound((r) => r + 1)}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <KeyRound /> Reset password
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Reset password for {user.name}</DialogTitle>
        <DialogDescription>They will be signed out everywhere and must use the new password.</DialogDescription>
        <ResetPasswordForm key={round} user={user} />
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordForm({ user }: { user: UserRow }) {
  const { state, onSubmit, pending } = useFormAction(resetUserPassword.bind(null, user.id));
  const [password, setPassword] = useState("");
  return (
    <form
      onSubmit={(e) => {
        setPassword(String(new FormData(e.currentTarget).get("password") ?? ""));
        onSubmit(e);
      }}
      className="mt-5 flex flex-col gap-4"
      noValidate
    >
      <FormMessage state={state} />
      {state.ok ? (
        <LoginDetails name={user.name} email={user.email} password={password} />
      ) : (
        <>
          <PasswordField id={`reset-${user.id}`} label="New temporary password" state={state} />
          <SubmitButton pending={pending} pendingText="Resetting…">
            Reset password
          </SubmitButton>
        </>
      )}
    </form>
  );
}

export function UsersTable({ users, currentUserId }: { users: UserRow[]; currentUserId: string }) {
  const [message, setMessage] = useState<ActionState>({});
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionState>) => startTransition(async () => setMessage(await fn()));

  return (
    <>
      {message.message && (
        <div className="px-5 pt-4">
          <FormMessage state={message} />
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>User</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Last sign-in</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((u) => {
            const self = u.id === currentUserId;
            return (
              <TableRow key={u.id} className={u.isActive ? undefined : "opacity-60"}>
                <TableCell>
                  <p className="font-medium">
                    {u.name} {self && <span className="font-normal text-muted-foreground">(you)</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{u.email}</p>
                </TableCell>
                <TableCell>
                  <NativeSelect
                    aria-label={`Role for ${u.name}`}
                    className="h-8 w-40"
                    defaultValue={u.role}
                    disabled={self || pending}
                    onChange={(e) => run(() => updateUserRole(u.id, e.target.value))}
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </NativeSelect>
                </TableCell>
                <TableCell>{u.isActive ? <Badge tone="success">Active</Badge> : <Badge>Deactivated</Badge>}</TableCell>
                <TableCell className="text-muted-foreground">
                  {u.lastLoginAt ? <LocalTime value={u.lastLoginAt} mode="relative" /> : "Never"}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <ResetPasswordDialog user={u} />
                    {!self && (
                      <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => setUserActive(u.id, !u.isActive))}>
                        {u.isActive ? "Deactivate" : "Reactivate"}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}
