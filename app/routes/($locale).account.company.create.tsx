import {Link, redirect, useActionData, useLoaderData} from 'react-router';
import {getSeoMeta, type SeoConfig} from '@shopify/hydrogen';
import type {Route} from './+types/($locale).account.company.create';

import {getRootSeo} from '~/lib/seo';
import {getPathPrefix} from '~/lib/i18n';
import {createCompany, fetchPaymentTermsTemplates} from '~/lib/backend';
import {COMPANY_QUERY} from '~/graphql/customer-account/CompanyOverviewQuery';
import {
  CreateCompanyForm,
  NO_PAYMENT_TERMS,
  createCompanySchema,
} from '~/components/Account/Location';
import {
  addressSchema,
  toAddressInput,
  type AddressValues,
} from '~/components/Address';

export const meta: Route.MetaFunction = ({data, matches}) => {
  return getSeoMeta(getRootSeo(matches), data?.seo) ?? [];
};

/**
 * The signed-in customer, and the company they already belong to if any.
 *
 * Signing in is not a policy choice here, it's what the API allows: attaching a
 * person to a company is `companyAssignCustomerAsContact(companyId, customerId)`
 * and a customer id only exists for someone signed in. `companyCreate`'s own
 * `companyContact` field takes an email, which fails as TAKEN for anyone already
 * registered — so an anonymous creator could never be attached, and the company
 * would be unmanageable.
 */
async function requireViewer(
  customerAccount: Route.LoaderArgs['context']['customerAccount'],
) {
  if (!(await customerAccount.isLoggedIn())) {
    throw await customerAccount.login();
  }

  const {data} = await customerAccount.query(COMPANY_QUERY);
  const customer = data?.customer;
  const contact = customer?.companyContacts?.nodes?.[0] ?? null;

  return {
    customerId: (customer?.id as string | undefined) ?? null,
    email:
      (customer?.emailAddress?.emailAddress as string | undefined) ?? null,
    existingCompany:
      (contact?.company as {id: string; name: string} | undefined) ?? null,
  };
}

export async function loader({context}: Route.LoaderArgs) {
  const {customerAccount, storefront} = context;

  const viewer = await requireViewer(customerAccount);

  const seo: SeoConfig = {
    title: 'Create a company',
    url: `${getPathPrefix(storefront)}/account/company/create`,
  };

  // Already a member: show what they belong to rather than 404ing. This is a
  // real, reachable state — someone following an old link deserves an
  // explanation, not a dead end.
  if (viewer.existingCompany) {
    return {
      existingCompany: viewer.existingCompany,
      contactEmail: viewer.email,
      paymentTermsOptions: [],
      seo,
    };
  }

  const paymentTermsOptions = await fetchPaymentTermsTemplates();

  return {
    existingCompany: null,
    contactEmail: viewer.email,
    paymentTermsOptions: paymentTermsOptions.map(({id, name}) => ({id, name})),
    seo,
  };
}

export async function action({request, context}: Route.ActionArgs) {
  const {customerAccount} = context;

  const viewer = await requireViewer(customerAccount);

  // Re-checked server-side. Shopify allows one company per customer so a second
  // attempt would fail anyway, but its error wouldn't explain why.
  if (viewer.existingCompany) {
    return {
      error: `You already belong to ${viewer.existingCompany.name}.`,
    };
  }

  if (!viewer.customerId) {
    return {error: 'Could not identify your customer account.'};
  }

  const formData = await request.formData();
  const raw = Object.fromEntries(formData);

  const parsed = createCompanySchema.safeParse({
    ...raw,
    editableShippingAddress: raw.editableShippingAddress === 'true',
  });

  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ?? 'Please check the form and retry.',
    };
  }

  const values = parsed.data;

  /** The addresses arrive as JSON, edited in a dialog with its own form. */
  function parseAddress(field: string): AddressValues | null | 'invalid' {
    const value = raw[field];
    if (typeof value !== 'string' || !value) return null;

    try {
      const result = addressSchema.safeParse(JSON.parse(value));
      return result.success ? result.data : 'invalid';
    } catch {
      return 'invalid';
    }
  }

  const shippingAddress = parseAddress('shippingAddress');
  const billingAddress = parseAddress('billingAddress');
  const billingSameAsShipping = raw.billingSameAsShipping === 'true';

  if (shippingAddress === 'invalid' || billingAddress === 'invalid') {
    return {error: 'That address is incomplete. Please check it and retry.'};
  }

  if (!shippingAddress) {
    return {error: 'A shipping address is required.'};
  }

  const result = await createCompany({
    customerId: viewer.customerId,
    companyName: values.companyName,
    location: {
      name: values.name,
      // Only sent when the customer typed one. A generated slug looked
      // helpful but Shopify enforces uniqueness on externalId and **keeps it
      // reserved after deletion**, so any rolled-back attempt permanently
      // burned that name — rejected as taken while appearing in no listing or
      // search. An id the customer chose is at least visible and fixable.
      ...(values.externalId ? {externalId: values.externalId} : {}),
      shippingAddress: toAddressInput(shippingAddress),
      billingSameAsShipping,
      ...(!billingSameAsShipping && billingAddress
        ? {billingAddress: toAddressInput(billingAddress)}
        : {}),
      ...(values.taxRegistrationId
        ? {taxRegistrationId: values.taxRegistrationId}
        : {}),
      taxExempt: values.taxSetting === 'NO_COLLECT',
      buyerExperienceConfiguration: {
        checkoutToDraft: values.orderSubmission === 'DRAFT',
        editableShippingAddress: values.editableShippingAddress,
        ...(values.paymentTermsTemplateId !== NO_PAYMENT_TERMS
          ? {paymentTermsTemplateId: values.paymentTermsTemplateId}
          : {}),
      },
    },
  });

  if (!result.ok) return {error: result.error};

  // Reachable now that they're a member.
  return redirect('/account/company');
}

export default function CreateCompanyPage() {
  const {existingCompany, contactEmail, paymentTermsOptions} =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  if (existingCompany) {
    return (
      <div className="mx-auto w-full max-w-[900px] px-6 py-8">
        <h1 className="mb-2 text-3xl font-extrabold tracking-tight text-navy">
          You already have a company
        </h1>
        <p className="text-sm text-slate-600">
          Your account belongs to{' '}
          <span className="font-semibold">{existingCompany.name}</span>. A
          customer can only belong to one company.
        </p>
        <Link
          to="/account/company"
          prefetch="intent"
          className="mt-6 inline-block rounded bg-navy px-4 py-2 text-sm font-semibold text-white no-underline"
        >
          Go to {existingCompany.name}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-8">
      <h1 className="mt-1 mb-6 text-3xl font-extrabold tracking-tight text-navy">
        Create a company
      </h1>

      <CreateCompanyForm
        contactEmail={contactEmail}
        paymentTermsOptions={paymentTermsOptions}
        serverError={actionData?.error ?? null}
      />
    </div>
  );
}
