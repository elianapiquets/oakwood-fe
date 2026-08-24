import {useEffect, useState} from 'react';
import {useFetcher} from 'react-router';
import {useForm} from 'react-hook-form';
import {PencilIcon, Trash2Icon} from 'lucide-react';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Form,
} from '~/components/ui';
import type {ContactRoleOption} from './constants';

type RoleValues = {companyContactRoleId: string};

/**
 * Per-row actions for a location's customers: change role, and remove from this
 * location.
 *
 * Both submit to the location route's action, which re-checks the viewer's
 * permission — the icons being hidden is presentation only.
 */
export function LocationContactActions({
  contactId,
  contactLabel,
  roleAssignmentId,
  currentRoleId,
  roleOptions,
  canChangeRole,
  canRemove,
}: {
  contactId: string;
  /** Name or email, for the confirmation copy. */
  contactLabel: string;
  /** Null when the contact has no role here — then there's nothing to revoke. */
  roleAssignmentId: string | null;
  currentRoleId: string | null;
  roleOptions: ContactRoleOption[];
  canChangeRole: boolean;
  canRemove: boolean;
}) {
  const [roleOpen, setRoleOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const fetcher = useFetcher<{error?: string}>();

  const isBusy = fetcher.state !== 'idle';
  const error = !isBusy ? (fetcher.data?.error ?? null) : null;

  const methods = useForm<RoleValues>({
    defaultValues: {
      companyContactRoleId: currentRoleId ?? roleOptions[0]?.id ?? '',
    },
  });

  useEffect(() => {
    if (roleOpen) {
      methods.reset({
        companyContactRoleId: currentRoleId ?? roleOptions[0]?.id ?? '',
      });
    }
  }, [roleOpen, currentRoleId, roleOptions, methods]);

  const saveRole = methods.handleSubmit((values) => {
    void fetcher.submit(
      {
        intent: 'change-role',
        companyContactId: contactId,
        roleAssignmentId: roleAssignmentId ?? '',
        companyContactRoleId: values.companyContactRoleId,
      },
      {method: 'post'},
    );
    setRoleOpen(false);
  });

  function remove() {
    void fetcher.submit(
      {
        intent: 'remove-contact',
        companyContactId: contactId,
        roleAssignmentId: roleAssignmentId ?? '',
      },
      {method: 'post'},
    );
    setRemoveOpen(false);
  }

  return (
    <>
      <div className="flex items-center justify-end gap-1">
        {canChangeRole ? (
          <button
            type="button"
            onClick={() => setRoleOpen(true)}
            disabled={isBusy}
            title="Change role"
            aria-label={`Change role for ${contactLabel}`}
            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy disabled:text-slate-300"
          >
            <PencilIcon aria-hidden="true" className="size-4" />
          </button>
        ) : null}

        {canRemove && roleAssignmentId ? (
          <button
            type="button"
            onClick={() => setRemoveOpen(true)}
            disabled={isBusy}
            title="Remove from this location"
            aria-label={`Remove ${contactLabel} from this location`}
            className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:text-slate-300"
          >
            <Trash2Icon aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-1 text-right text-xs text-red-600">
          {error}
        </p>
      ) : null}

      {canChangeRole ? (
        <Dialog open={roleOpen} onOpenChange={setRoleOpen} modal>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Change role</DialogTitle>
            </DialogHeader>

            <p className="text-sm text-slate-500">{contactLabel}</p>

            <Form as="div" methods={methods}>
              <Form.Item name="companyContactRoleId">
                <Form.Label label="Role at this location" colon={false} />
                <Form.Select
                  id="companyContactRoleId"
                  options={roleOptions.map((role) => ({
                    value: role.id,
                    label: role.name,
                  }))}
                />
                <Form.Error />
              </Form.Item>
            </Form>

            <div className="flex items-center justify-end gap-4 pt-2">
              <button
                type="button"
                onClick={() => setRoleOpen(false)}
                className="text-sm text-slate-600 underline"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveRole()}
                className="rounded bg-navy px-4 py-2 text-sm font-semibold text-white"
              >
                Save
              </button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {canRemove ? (
        <Dialog open={removeOpen} onOpenChange={setRemoveOpen} modal>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Remove from this location</DialogTitle>
            </DialogHeader>

            <p className="text-sm text-slate-700">
              {contactLabel} will no longer be able to order for this location.
            </p>
            {/* Worth being explicit: this revokes one role assignment, it does
                not remove them from the company or its other locations. */}
            <p className="text-xs text-slate-500">
              They stay part of the company, and keep any other locations.
            </p>

            <div className="flex items-center justify-end gap-4 pt-2">
              <button
                type="button"
                onClick={() => setRemoveOpen(false)}
                className="text-sm text-slate-600 underline"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={remove}
                className="rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Remove
              </button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
