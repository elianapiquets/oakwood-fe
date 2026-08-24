import {useSubmit, useNavigation} from 'react-router';
import {useForm} from 'react-hook-form';
import type {SubmitHandler} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';

import {Form} from '~/components/ui';
import {
  CREATE_LOCATION_DEFAULTS,
  createLocationSchema,
  type CreateLocationValues,
  type PaymentTermsOption,
} from './constants';
import {
  LocationFields,
  appendAddresses,
  useLocationAddresses,
  validateAddresses,
} from './LocationFields';

/**
 * Create a company location.
 *
 * All the fields live in `LocationFields`, shared with create-company; this owns
 * the form instance and the submit.
 *
 * No company id is submitted: the route action reads the company from the
 * signed-in customer's session, so a customer can only add a location to their
 * own company.
 */
export function CreateLocationForm({
  companyName,
  contactEmail,
  paymentTermsOptions,
  serverError,
}: {
  companyName: string;
  contactEmail?: string | null;
  paymentTermsOptions: PaymentTermsOption[];
  serverError?: string | null;
}) {
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSaving = navigation.state !== 'idle';

  const methods = useForm<CreateLocationValues>({
    resolver: zodResolver(createLocationSchema),
    defaultValues: CREATE_LOCATION_DEFAULTS,
  });

  const addresses = useLocationAddresses();

  const onSubmit: SubmitHandler<CreateLocationValues> = (values) => {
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
      <LocationFields
        methods={methods}
        paymentTermsOptions={paymentTermsOptions}
        contactEmail={contactEmail}
        addresses={addresses}
      />

      {serverError ? (
        <p
          role="alert"
          className="mt-6 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {serverError}
        </p>
      ) : null}

      <div className="mt-6 flex items-center justify-end gap-3">
        <span className="text-xs text-slate-500">Adding to {companyName}</span>
        <button
          type="submit"
          disabled={isSaving}
          className="rounded bg-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {isSaving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Form>
  );
}
