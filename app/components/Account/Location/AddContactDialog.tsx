import {useEffect, useState} from 'react';
import {useFetcher} from 'react-router';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import * as z from 'zod';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Form,
} from '~/components/ui';
import type {ContactRoleOption} from './constants';

const addContactSchema = z.object({
  firstName: z.string().trim(),
  lastName: z.string().trim(),
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email'),
  companyContactRoleId: z.string().min(1, 'Pick a role'),
});

type AddContactValues = z.infer<typeof addContactSchema>;

/**
 * Adds a customer to this location.
 *
 * Email uniqueness isn't checked here: Shopify enforces one company per
 * customer and rejects a taken address with `code: 'TAKEN'`, so the server's
 * answer is authoritative and a client-side check would only duplicate it —
 * and could disagree with it.
 */
export function AddContactDialog({
  roleOptions,
  trigger,
}: {
  roleOptions: ContactRoleOption[];
  /** Renders the opener, so the card decides where the button sits. */
  trigger: (open: () => void, isBusy: boolean) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const fetcher = useFetcher<{error?: string; ok?: boolean}>();

  const isBusy = fetcher.state !== 'idle';
  const error = !isBusy ? (fetcher.data?.error ?? null) : null;

  const methods = useForm<AddContactValues>({
    resolver: zodResolver(addContactSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      companyContactRoleId: roleOptions[0]?.id ?? '',
    },
  });

  useEffect(() => {
    if (open) {
      methods.reset({
        firstName: '',
        lastName: '',
        email: '',
        companyContactRoleId: roleOptions[0]?.id ?? '',
      });
    }
  }, [open, roleOptions, methods]);

  // Close only on a confirmed success, so a rejected email (the common case)
  // keeps the dialog and its message in front of the user.
  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data?.ok) setOpen(false);
  }, [fetcher.state, fetcher.data]);

  const onSubmit = methods.handleSubmit((values) => {
    void fetcher.submit({intent: 'add-contact', ...values}, {method: 'post'});
  });

  return (
    <>
      {trigger(() => setOpen(true), isBusy)}

      <Dialog open={open} onOpenChange={setOpen} modal>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add customer to location</DialogTitle>
          </DialogHeader>

          {error ? (
            <p
              role="alert"
              className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </p>
          ) : null}

          <Form as="div" methods={methods} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Form.Item name="firstName">
                <Form.Label label="First name" colon={false} />
                <Form.Input id="firstName" />
                <Form.Error />
              </Form.Item>

              <Form.Item name="lastName">
                <Form.Label label="Last name" colon={false} />
                <Form.Input id="lastName" />
                <Form.Error />
              </Form.Item>
            </div>

            <Form.Item name="email">
              <Form.Label label="Email" colon={false} required />
              <Form.Input id="email" type="email" />
              <Form.Error />
            </Form.Item>

            <Form.Item name="companyContactRoleId">
              <Form.Label label="Permissions" colon={false} required />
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

          {/* `companyContactSendWelcomeEmail` is the right mutation but returns
              ACCESS_DENIED for this app on every API version — a plan
              capability, not a scope: the same token's `companyContactCreate`
              is authorized. So the notification is a manual admin step, and
              saying so beats a checkbox that silently does nothing. */}
          <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            No email is sent from here. To notify them, send the B2B access
            email from the Shopify admin.
          </p>

          <p className="text-xs text-slate-500">
            They&apos;ll be able to sign in and order for this location straight
            away — sign-in uses a one-time code, so there&apos;s nothing to
            activate.
          </p>

          <div className="flex items-center justify-end gap-4 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-sm text-slate-600 underline"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void onSubmit()}
              disabled={isBusy}
              className="rounded bg-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {isBusy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
