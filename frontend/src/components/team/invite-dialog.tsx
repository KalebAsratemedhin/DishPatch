'use client';

import { inviteBody, type Branch, type OrgRole } from '@dishpatch/contracts';
import { ChefHat, Crown, Mail, Store, UserCog } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ChoiceCards } from '@dishpatch/ui/components/choice-cards';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { SubmitButton } from '@/components/forms/form-section';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@dishpatch/ui/components/dialog';
import { Input } from '@dishpatch/ui/components/input';
import { Select } from '@dishpatch/ui/components/select';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { ORG_ROLE_DESCRIPTIONS, ORG_ROLE_LABELS } from '@/lib/roles';
import { useCreateInvitationMutation } from '@/store/api/organization-api';

const ROLE_ICONS = { org_owner: Crown, branch_manager: UserCog, branch_staff: ChefHat };

export function InviteDialog({ branches }: { branches: Branch[] }) {
  const { active } = useActiveOrganization();
  const isOwner = active!.role === 'org_owner';
  // Managers can only invite staff to their own branch.
  const roles: OrgRole[] = isOwner
    ? ['branch_manager', 'branch_staff', 'org_owner']
    : ['branch_staff'];
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<OrgRole>(roles[0]!);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [invite, { isLoading }] = useCreateInvitationMutation();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const raw = {
      email: form.get('email'),
      role,
      branchId: role === 'org_owner' ? null : (active!.branchId ?? form.get('branchId')),
    };
    const result = validate(inviteBody, raw);
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await invite(result.data).unwrap();
      toast.success(`Invitation sent to ${result.data.email}`);
      setOpen(false);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setErrors({});
        setFormError(null);
      }}
    >
      <DialogTrigger render={<Button />}>Invite someone</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Invite to {active!.name}</DialogTitle>
            <DialogDescription>
              We’ll email them a link to join. It works for 7 days.
            </DialogDescription>
          </DialogHeader>
          <FormError message={formError} />
          <Field id="invite-email" label="Email" icon={Mail} error={errors.email}>
            <Input
              id="invite-email"
              name="email"
              type="email"
              autoComplete="off"
              placeholder="name@restaurant.com"
              {...invalid('invite-email', errors.email)}
            />
          </Field>
          {roles.length > 1 ? (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">Role</legend>
              <ChoiceCards
                name="role"
                value={role}
                onValueChange={setRole}
                options={roles.map((r) => ({
                  value: r,
                  label: ORG_ROLE_LABELS[r],
                  description: ORG_ROLE_DESCRIPTIONS[r],
                  icon: ROLE_ICONS[r],
                }))}
              />
            </fieldset>
          ) : (
            <p className="rounded-xl bg-muted/60 px-3.5 py-2.5 text-sm text-muted-foreground">
              They’ll join as <span className="font-medium text-foreground">Staff</span>:{' '}
              {ORG_ROLE_DESCRIPTIONS.branch_staff.toLowerCase()}
            </p>
          )}
          {role !== 'org_owner' && (
            <Field id="invite-branch" label="Branch" icon={Store} error={errors.branchId}>
              <Select
                id="invite-branch"
                name="branchId"
                defaultValue={active!.branchId ?? branches[0]?.id ?? null}
                disabled={Boolean(active!.branchId)}
                placeholder="Choose a branch"
                options={branches.map((b) => ({
                  value: b.id,
                  label: b.name,
                  description: `${b.address.line1}, ${b.address.city}`,
                }))}
              />
            </Field>
          )}
          <DialogFooter>
            <SubmitButton
              pending={isLoading}
              pendingLabel="Sending…"
              disabled={role !== 'org_owner' && branches.length === 0}
            >
              <Mail /> Send invitation
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
