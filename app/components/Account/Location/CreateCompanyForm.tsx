import {useSubmit, useNavigation} from 'react-router';
import {useForm} from 'react-hook-form';
import type {SubmitHandler} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';

import {Form} from '~/components/ui';
import {CompanyCard} from '~/components/Account/company/CompanyCard';
import {
  CREATE_COMPANY_DEFAULTS,
  createCompanySchema,
  type CreateCompanyValues,
  type PaymentTermsOption,
} from './constants';
import {
  LocationFields,
  appendAddresses,
  useLocationAddresses,
  validateAddresses,
} from './LocationFields';

/**
 * Create a company and its first location.
 *
 * The location half is `LocationFields`, shared with create-location, so the two
 * forms can't drift. This adds the company card and owns the submit.
 *
 * A first location is required, not optional: a company with none has nothing to
 * order against, and Shopify won't accept a location without a shipping address
 * — so the address is mandatory here too.
 */
export function CreateCompanyForm({
  contactEmail,
  paymentTermsOptions,
  serverError,
}: {
  contactEmail?: string | null;
  paymentTermsOptions: PaymentTermsOption[];
  serverError?: string | null;
}) {
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSaving = navigation.state !== 'idle';

  const methods = useForm<CreateCompanyValues>({
    resolver: zodResolver(createCompanySchema),
    defaultValues: CREATE_COMPANY_DEFAULTS,
  });

  const addresses = useLocationAddresses();

  const onSubmit: SubmitHandler<CreateCompanyValues> = (values) => {
    const addressError = validateAddresses(addresses);
    if (addressError) {
      addresses.setAddressError(addressError);
      return;
    }
    addresses.setAddressError(null);

    const formData = new FormData();
    for (const [key, value] of Object.entries(values)) {
      formData.append(key, String(value));
    }
    appendAddresses(formData, addresses);

    void submit(formData, {method: 'post'});
  };

  return (
    <Form
      methods={methods}
      onSubmit={(event) => void methods.handleSubmit(onSubmit)(event)}
    >
      <CompanyCard title="Company details">
        <div className="flex flex-col gap-1.5 px-4 py-4">
          <Form.Item name="companyName">
            <Form.Label label="Company name" colon={false} required />
            <Form.Input id="companyName" placeholder="Acme Chemical" />
            <Form.Error />
          </Form.Item>
          <p className="text-xs text-slate-500">
            Check this matches your registered name — a company can&apos;t be
            renamed from here, and duplicates are rejected.
          </p>
        </div>
      </CompanyCard>

      <div className="mt-6">
        <LocationFields
          methods={methods}
          paymentTermsOptions={paymentTermsOptions}
          contactEmail={contactEmail}
          addresses={addresses}
        />
      </div>

      {/* Set at creation and cleared by a person in the Shopify admin. Said
          plainly here because Shopify has no native pending state — it's our
          own convention, so nothing else in the system signals it. */}
      <p className="mt-6 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        Your company will be created straight away and reviewed before it can be
        edited. You&apos;ll be its admin.
      </p>

      {serverError ? (
        <p
          role="alert"
          className="mt-6 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {serverError}
        </p>
      ) : null}

      <div className="mt-6 flex items-center justify-end gap-3">
        <button
          type="submit"
          disabled={isSaving}
          className="rounded bg-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {isSaving ? 'Creating…' : 'Create company'}
        </button>
      </div>
    </Form>
  );
}
