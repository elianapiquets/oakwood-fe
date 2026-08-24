import {redirect, useActionData, useLoaderData} from 'react-router';
import {getSeoMeta, type SeoConfig} from '@shopify/hydrogen';
import type {Route} from './+types/($locale).account.company.create-location';

import {getRootSeo} from '~/lib/seo';
import {getPathPrefix} from '~/lib/i18n';
import {locationIdToParam} from '~/lib/orderFilters';
import {
  createCompanyLocation,
  fetchPaymentTermsTemplates,
} from '~/lib/backend';
import {COMPANY_QUERY} from '~/graphql/customer-account/CompanyOverviewQuery';
import {companyIsApproved, isCompanyAdmin} from '~/lib/b2bRoles';
import {
  CreateLocationForm,
  NO_PAYMENT_TERMS,
  createLocationSchema,
} from '~/components/Account/Location';
import {
  addressSchema,
  toAddressInput,
  type AddressValues,
} from '~/components/Address';
import {CompanyBreadcrumb} from '~/components/Account/company/CompanyCard';

export const meta: Route.MetaFunction = ({data, matches}) => {
  return getSeoMeta(getRootSeo(matches), data?.seo) ?? [];
};

/**
 * The company is never a request parameter. Both the loader and the action read
 * it from the signed-in customer's own `companyContacts`, so a customer can
 * only add a location to their own company — and a customer with no company
 * can't reach the page at all.
 *
 * That check has to live here: `oakwood-be` authenticates with one shared
 * `x-api-key` and cannot tell one customer from another.
 */
async function requireCustomerCompany(
  customerAccount: Route.LoaderArgs['context']['customerAccount'],
) {
  if (!(await customerAccount.isLoggedIn())) {
    throw await customerAccount.login();
  }

  const {data} = await customerAccount.query(COMPANY_QUERY);
  const contact = data?.customer?.companyContacts?.nodes?.[0] ?? null;
  const company = contact?.company ?? null;

  if (!company || !contact?.id) {
    throw new Response('No company for this customer', {status: 404});
  }

  // Adding a location is a company-level act. Shopify has no company-level
  // role, so this reads the `custom.company_admin` list — and fails closed.
  // Checked here rather than only hiding the button, since the action can be
  // posted to directly.
  const canAdminCompany = isCompanyAdmin(
    (company as any).companyAdmin?.value ?? null,
    (data?.customer?.id as string | undefined) ?? null,
  );

  if (!canAdminCompany) {
    throw new Response('Not a company admin', {status: 403});
  }

  // A company awaiting review can't be reshaped either.
  if (!companyIsApproved((company as any).approved?.value ?? null)) {
    throw new Response('Company awaiting approval', {status: 403});
  }

  // The contact id comes from the session too, for the same reason the company
  // does — the new location is assigned to whoever is signed in, never to an
  // id supplied by the form.
  return {
    company: company as {id: string; name: string},
    contactId: contact.id as string,
    contactEmail:
      (data?.customer?.emailAddress?.emailAddress as string | undefined) ??
      null,
  };
}

export async function loader({context}: Route.LoaderArgs) {
  const {customerAccount, storefront} = context;

  const {company, contactEmail} = await requireCustomerCompany(customerAccount);

  // Fetched, not hardcoded: `companyLocationCreate` needs a real
  // PaymentTermsTemplate gid.
  const paymentTermsOptions = await fetchPaymentTermsTemplates();

  const seo: SeoConfig = {
    title: `New location for ${company.name}`,
    url: `${getPathPrefix(storefront)}/account/company/create-location`,
  };

  return {
    company,
    contactEmail,
    paymentTermsOptions: paymentTermsOptions.map(({id, name}) => ({id, name})),
    seo,
  };
}

export async function action({request, context}: Route.ActionArgs) {
  const {customerAccount} = context;

  const {company, contactId} = await requireCustomerCompany(customerAccount);

  const formData = await request.formData();
  const raw = Object.fromEntries(formData);

  // Re-validated server-side: the client resolver is a convenience, not a
  // guarantee, and FormData arrives as strings either way.
  const parsed = createLocationSchema.safeParse({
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

  /**
   * The addresses arrive as JSON, one blob each, because they're edited in a
   * dialog with its own form rather than as fields of this one. Re-validated
   * here for the same reason the rest is: the client resolver is a convenience,
   * not a guarantee.
   */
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

  // Shopify rejects the mutation outright without a shipping address.
  if (!shippingAddress) {
    return {error: 'A shipping address is required.'};
  }

  const input = {
    name: values.name,
    // Only sent when the customer typed one. A generated slug looked
    // helpful but Shopify enforces uniqueness on externalId and **keeps it
    // reserved after deletion**, so any rolled-back attempt permanently
    // burned that name — rejected as taken while appearing in no listing or
    // search. An id the customer chose is at least visible and fixable.
    ...(values.externalId ? {externalId: values.externalId} : {}),
    // Shopify creates a location with no contacts, which the account pages then
    // 404 on: they authorize against the customer's own
    // `companyContacts.locations`. Assigning the creator makes the location they
    // just made reachable, and puts it in their locations list.
    assignContactId: contactId,
    shippingAddress: toAddressInput(shippingAddress),
    // When this is true Shopify ignores `billingAddress` entirely, so it's only
    // sent when the customer supplied a different one.
    billingSameAsShipping,
    ...(!billingSameAsShipping && billingAddress
      ? {billingAddress: toAddressInput(billingAddress)}
      : {}),
    ...(values.taxRegistrationId
      ? {taxRegistrationId: values.taxRegistrationId}
      : {}),
    // The three admin tax choices collapse to one boolean; the middle one needs
    // a `taxExemptions` list this form doesn't collect yet.
    taxExempt: values.taxSetting === 'NO_COLLECT',
    buyerExperienceConfiguration: {
      checkoutToDraft: values.orderSubmission === 'DRAFT',
      editableShippingAddress: values.editableShippingAddress,
      ...(values.paymentTermsTemplateId !== NO_PAYMENT_TERMS
        ? {paymentTermsTemplateId: values.paymentTermsTemplateId}
        : {}),
    },
  };

  const result = await createCompanyLocation(company.id, input);

  if (!result.ok) {
    return {error: result.error};
  }

  return redirect(
    `/account/company/${locationIdToParam(result.location.id)}`,
  );
}

export default function CreateLocationPage() {
  const {company, contactEmail, paymentTermsOptions} =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-8">
      <CompanyBreadcrumb path="/account/company" />
      <h1 className="mt-1 mb-6 text-3xl font-extrabold tracking-tight text-navy">
        New location for {company.name}
      </h1>

      <CreateLocationForm
        companyName={company.name}
        contactEmail={contactEmail}
        paymentTermsOptions={paymentTermsOptions}
        serverError={actionData?.error ?? null}
      />
    </div>
  );
}
