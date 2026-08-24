import {Link, useLoaderData} from 'react-router';
import {getSeoMeta, type SeoConfig} from '@shopify/hydrogen';
import type {Route} from './+types/($locale).account.company.$id';
import {getRootSeo} from '~/lib/seo';
import {getPathPrefix} from '~/lib/i18n';
import {
  fetchCompanyLocationBilling,
  fetchCompanyContactRoles,
  fetchPaymentTermsTemplates,
  updateCompanyLocationContact,
  updateCompanyLocationPaymentTerms,
  updateCompanyLocationTax,
} from '~/lib/backend';
import {locationIdToParam, locationParamToGid} from '~/lib/orderFilters';
import {companyIsApproved, roleCanEdit} from '~/lib/b2bRoles';
import {
  CompanyBreadcrumb,
  CompanyCard,
  InitialsBadge,
} from '~/components/Account/company/CompanyCard';
import {LOCATION_QUERY} from '~/graphql/customer-account/CompanyLocationQuery';
import {COMPANY_LOCATION_ASSIGN_ADDRESS_MUTATION} from '~/graphql/customer-account/CompanyLocationAddressMutation';
import {
  AddContactDialog,
  LocationAddressCard,
  LocationContactActions,
  LocationPaymentTermsCard,
  LocationTaxCard,
  NO_PAYMENT_TERMS,
} from '~/components/Account/Location';
import {
  addressSchema,
  toAddressInput,
  type AddressValues,
} from '~/components/Address';

/**
 * Verified against the live 2026-04 schema — the bundled
 * `customer-account.schema.json` advertises several fields this API doesn't
 * have. Notably absent on `CompanyLocation`: `company`, `paymentInstruments`,
 * `taxExemptions`/`taxExemptionsDetails`; `CompanyAddress` exposes
 * `formattedAddress`, not `formatted`; and `BuyerExperienceConfiguration` has
 * only `deposit` and `payNowOnly` — no named payment-terms template. The
 * named terms ("Net 30") are therefore read off the most recent order at the
 * location, via `paymentInformation.paymentTerms.paymentTermsName`, which
 * Shopify documents as the name of the template the terms were created from.
 *
 * The company name and the authorization check come from `customer` in the
 * same document, so the page costs one request rather than two.
 */

export const meta: Route.MetaFunction = ({data, matches}) => {
  return getSeoMeta(getRootSeo(matches), data?.seo) ?? [];
};

type LocationPermissions = {
  shippingAddress: boolean;
  billingAddress: boolean;
  location: boolean;
  contacts: boolean;
  contactRoles: boolean;
};

const NO_PERMISSIONS: LocationPermissions = {
  shippingAddress: false,
  billingAddress: false,
  location: false,
  contacts: false,
  contactRoles: false,
};

/**
 * What the signed-in contact may change at this location.
 *
 * Derived from the viewer's own role assignment, per resource — not from the
 * role's name, which is editable in Admin and would fail permissively. A
 * contact with no assignment here gets nothing, which is the safe direction.
 */
function locationPermissions(
  viewerContactId: string | null,
  roleAssignments: any[],
  /**
   * Our own `custom.approved` flag. An unapproved company is read-only for
   * everyone, whatever their role — the point of the gate is that a
   * self-created company can't configure itself before a human has seen it.
   */
  approvedValue?: string | null,
): LocationPermissions {
  if (!companyIsApproved(approvedValue)) return NO_PERMISSIONS;
  if (!viewerContactId) return NO_PERMISSIONS;

  const mine = roleAssignments.find(
    (assignment) => assignment?.contact?.id === viewerContactId,
  );
  const role = mine?.role;
  if (!role) return NO_PERMISSIONS;

  return {
    shippingAddress: roleCanEdit(role.shippingAddressPermission, role.name),
    billingAddress: roleCanEdit(role.billingAddressPermission, role.name),
    location: roleCanEdit(role.locationPermission, role.name),
    contacts: roleCanEdit(role.contactPermission, role.name),
    contactRoles: roleCanEdit(role.contactRolePermission, role.name),
  };
}

/**
 * Shopify's `CompanyAddress` into the dialog's shape. Blank rather than null
 * throughout, because the form fields are controlled — and `null` when there's
 * no address at all, which is what makes the card read "Add" instead of "Edit".
 */
function toAddressValues(node: any): AddressValues | null {
  if (!node) return null;

  return {
    countryCode: node.countryCode ?? 'US',
    firstName: node.firstName ?? '',
    lastName: node.lastName ?? '',
    recipient: node.recipient ?? '',
    address1: node.address1 ?? '',
    address2: node.address2 ?? '',
    city: node.city ?? '',
    zoneCode: node.zoneCode ?? '',
    zip: node.zip ?? '',
    phone: node.phone ?? '',
  };
}

/**
 * Setting an address is an Admin operation, so it goes through the backend —
 * but the ownership check has to happen here. The backend authenticates the
 * storefront with one shared key and can't tell whose location this is, so the
 * location is re-read from the signed-in customer's own contacts first, exactly
 * as the loader does.
 */
export async function action({context, params, request}: Route.ActionArgs) {
  const {customerAccount} = context;

  if (!(await customerAccount.isLoggedIn())) {
    throw await customerAccount.login();
  }

  if (!params.id) {
    throw new Response('Location not found', {status: 404});
  }

  const locationId = locationParamToGid(params.id);

  const {data} = await customerAccount.query(LOCATION_QUERY, {
    variables: {locationId},
  });

  const contact = data?.customer?.companyContacts?.nodes?.[0] ?? null;
  const myLocationIds = new Set(
    (contact?.locations?.nodes ?? []).map((node: any) => node.id),
  );

  if (!myLocationIds.has(locationId)) {
    throw new Response('Location not found', {status: 404});
  }

  const formData = await request.formData();
  const intent = formData.get('intent');

  const permissions = locationPermissions(
    contact?.id ?? null,
    data?.companyLocation?.roleAssignments?.nodes ?? [],
    contact?.company?.approved?.value ?? null,
  );

  if (intent === 'tax') {
    // Hiding the control is presentation; this is the check that counts.
    if (!permissions.location) {
      return {error: 'You do not have permission to change tax details.'};
    }

    const taxSetting = formData.get('taxSetting');

    const taxRegistrationId = String(
      formData.get('taxRegistrationId') ?? '',
    ).trim();

    const result = await updateCompanyLocationTax(
      locationIdToParam(locationId),
      {
        // Empty clears the id rather than storing a blank string.
        taxRegistrationId: taxRegistrationId || null,
        // The whole setting is one boolean on Shopify's side, which is why
        // the UI offers two choices rather than the admin's three.
        taxExempt: taxSetting === 'NO_COLLECT',
      },
    );

    if (!result.ok) return {error: result.error};

    return {ok: true};
  }

  if (intent === 'add-contact') {
    if (!permissions.contacts) {
      return {error: 'You do not have permission to add customers here.'};
    }

    const companyId = contact?.company?.id;
    if (!companyId) {
      return {error: 'No company for this customer'};
    }

    const result = await updateCompanyLocationContact(
      locationIdToParam(locationId),
      {
        action: 'create',
        companyId,
        email: String(formData.get('email') ?? '').trim(),
        firstName: String(formData.get('firstName') ?? '').trim(),
        lastName: String(formData.get('lastName') ?? '').trim(),
        companyContactRoleId: String(
          formData.get('companyContactRoleId') ?? '',
        ),
      },
    );

    if (!result.ok) return {error: result.error};

    return {ok: true};
  }

  if (intent === 'change-role' || intent === 'remove-contact') {
    const allowed =
      intent === 'change-role' ? permissions.contactRoles : permissions.contacts;

    if (!allowed) {
      return {error: 'You do not have permission to change customers here.'};
    }

    const companyContactId = String(formData.get('companyContactId') ?? '');
    const roleAssignmentId =
      String(formData.get('roleAssignmentId') ?? '') || null;

    if (!companyContactId) {
      return {error: 'No customer supplied'};
    }

    // No acting on yourself. Removing your own assignment, or demoting yourself
    // out of admin, locks you out of this page — recoverable only through
    // Shopify admin. The icons are hidden for your own row, and this is the
    // check that actually holds.
    if (companyContactId === contact?.id) {
      return {
        error:
          'You cannot change your own role or remove yourself from this location.',
      };
    }

    const result = await updateCompanyLocationContact(
      locationIdToParam(locationId),
      intent === 'remove-contact'
        ? {action: 'remove', companyContactId, roleAssignmentId}
        : {
            action: 'change-role',
            companyContactId,
            roleAssignmentId,
            companyContactRoleId: String(
              formData.get('companyContactRoleId') ?? '',
            ),
          },
    );

    if (!result.ok) return {error: result.error};

    return {ok: true};
  }

  if (intent === 'payment-terms') {
    if (!permissions.location) {
      return {error: 'You do not have permission to change payment terms.'};
    }

    const templateId = String(formData.get('paymentTermsTemplateId') ?? '');

    const result = await updateCompanyLocationPaymentTerms(
      locationIdToParam(locationId),
      // The local "no terms" option clears the template rather than sending a
      // sentinel Shopify wouldn't recognise.
      templateId === NO_PAYMENT_TERMS ? null : templateId,
    );

    if (!result.ok) return {error: result.error};

    return {ok: true};
  }

  if (intent !== 'address') {
    return {error: 'Unsupported action'};
  }

  const addressType = formData.get('addressType');
  if (addressType !== 'SHIPPING' && addressType !== 'BILLING') {
    return {error: 'Unsupported address type'};
  }

  // Hiding the button is presentation; this is the actual control. A contact
  // without edit permission at this location can still post to this action.
  const allowed =
    addressType === 'SHIPPING'
      ? permissions.shippingAddress
      : permissions.billingAddress;

  if (!allowed) {
    return {error: 'You do not have permission to change this address.'};
  }

  const raw = formData.get('address');
  if (typeof raw !== 'string') {
    return {error: 'No address supplied'};
  }

  let parsed;
  try {
    parsed = addressSchema.safeParse(JSON.parse(raw));
  } catch {
    return {error: 'That address could not be read.'};
  }

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? 'That address is incomplete.',
    };
  }

  // Straight through the Customer Account API: this is the one company write it
  // supports, so Shopify authorizes it against the signed-in customer's own
  // role instead of the backend's shared api key.
  const {data: assigned, errors} = await customerAccount.mutate(
    COMPANY_LOCATION_ASSIGN_ADDRESS_MUTATION,
    {
      variables: {
        locationId,
        // Blank fields are dropped, not sent as empty strings — Shopify parses
        // `phone`, so `phone: ''` reads as an invalid number.
        address: toAddressInput(parsed.data),
        addressTypes: [addressType],
      },
    },
  );

  const userErrors =
    assigned?.companyLocationAssignAddress?.userErrors ?? [];

  if (errors?.length || userErrors.length) {
    const first = userErrors[0];
    const path = (first?.field ?? [])
      .filter((part: string) => part !== 'input')
      .join('.');

    return {
      error:
        (path ? `${path}: ${first.message}` : first?.message) ??
        errors?.[0]?.message ??
        'Shopify rejected the address',
    };
  }

  return {ok: true};
}

export async function loader({context, params}: Route.LoaderArgs) {
  const {customerAccount, storefront} = context;

  if (!(await customerAccount.isLoggedIn())) {
    throw await customerAccount.login();
  }

  if (!params.id) {
    throw new Response('Location not found', {status: 404});
  }

  const locationId = locationParamToGid(params.id);

  const {data, errors} = await customerAccount.query(LOCATION_QUERY, {
    variables: {locationId},
  });

  const contact = data?.customer?.companyContacts?.nodes?.[0] ?? null;
  const location = data?.companyLocation;

  // Authorize against the contact's own locations: without this, any location
  // id in the URL could be probed.
  const myLocationIds = new Set(
    (contact?.locations?.nodes ?? []).map((node: any) => node.id),
  );

  if (!location || errors?.length || !myLocationIds.has(locationId)) {
    throw new Response('Location not found', {status: 404});
  }

  // Role per contact, so the customer list can show it inline.
  // The assignment's own id is what a revoke targets, and what a role change
  // removes before assigning the replacement — so it's carried per contact
  // alongside the display name.
  const assignmentByContactId = new Map<
    string,
    {assignmentId: string; roleId: string | null; roleName: string | null}
  >();
  for (const assignment of location.roleAssignments?.nodes ?? []) {
    if (assignment?.contact?.id && assignment.id) {
      assignmentByContactId.set(assignment.contact.id, {
        assignmentId: assignment.id,
        roleId: assignment.role?.id ?? null,
        roleName: assignment.role?.name ?? null,
      });
    }
  }

  type LocationContact = {
    id: string;
    name: string | null;
    email: string | null;
    title: string | null;
    role: string | null;
    roleAssignmentId: string | null;
    roleId: string | null;
    /**
     * The signed-in customer's own row. Marked so the list says which one is
     * you, and so the actions can be withheld — see below.
     */
    isViewer: boolean;
  };
  const contacts: LocationContact[] = (location.contacts?.nodes ?? []).map(
    (node: any) => ({
      id: node.id,
      name:
        [node.customer?.firstName, node.customer?.lastName]
          .filter(Boolean)
          .join(' ') || null,
      email: node.customer?.emailAddress?.emailAddress ?? null,
      title: node.title ?? null,
      role: assignmentByContactId.get(node.id)?.roleName ?? null,
      roleAssignmentId:
        assignmentByContactId.get(node.id)?.assignmentId ?? null,
      roleId: assignmentByContactId.get(node.id)?.roleId ?? null,
      isViewer: node.id === contact?.id,
    }),
  );

  // Two sources, in order of preference:
  //  1. the backend (Admin API) — the location's *configured* terms and its
  //     stored payment methods, neither of which the Customer Account API has
  //  2. the terms actually applied to the location's most recent order, which
  //     is the best the Customer Account API can offer
  // Both hit the backend; run them together rather than in series.
  const paymentTermsOptionsPromise = fetchPaymentTermsTemplates();
  // Role gids only exist on the Admin API — `Company.contactRoles` isn't in the
  // Customer Account schema.
  const contactRolesPromise = contact?.company?.id
    ? fetchCompanyContactRoles(contact.company.id)
    : Promise.resolve([]);

  const billing = await fetchCompanyLocationBilling(
    locationIdToParam(locationId),
  );

  const orderTermsName =
    location.orders?.nodes?.[0]?.paymentInformation?.paymentTerms
      ?.paymentTermsName ?? null;

  const paymentTerms = billing?.paymentTerms
    ? {
        name: billing.paymentTerms.name,
        description: billing.paymentTerms.description,
        dueInDays: billing.paymentTerms.dueInDays,
        source: 'configured' as const,
      }
    : orderTermsName
      ? {
          name: orderTermsName,
          description: null,
          dueInDays: null,
          source: 'order' as const,
        }
      : null;

  const paymentMethods = billing?.paymentMethods ?? [];

  // `fetchCompanyLocationBilling` returns null when the backend is unreachable
  // or the location isn't found. Distinguish that from "configured as nothing",
  // so a backend that's simply down doesn't read as absent configuration.
  const billingUnavailable = billing === null;

  // The Admin API (via the backend) has the real tax settings; the Customer
  // Account API only ever offered `taxIdentifier`.
  const tax = {
    taxId: billing?.tax?.taxId ?? location.taxIdentifier ?? null,
    taxExempt: billing?.tax?.taxExempt ?? null,
  };

  const seo: SeoConfig = {
    title: location.name,
    url: `${getPathPrefix(storefront)}/account/company/${locationIdToParam(location.id)}`,
  };

  return {
    location,
    shippingAddress: toAddressValues(location.shippingAddress),
    billingAddress: toAddressValues(location.billingAddress),
    contactRoleOptions: await contactRolesPromise,
    paymentTermsOptions: (await paymentTermsOptionsPromise).map(
      ({id, name}) => ({id, name}),
    ),
    permissions: locationPermissions(
      contact?.id ?? null,
      location.roleAssignments?.nodes ?? [],
      contact?.company?.approved?.value ?? null,
    ),
    pendingApproval: !companyIsApproved(
      contact?.company?.approved?.value ?? null,
    ),
    companyName: contact?.company?.name ?? null,
    contacts,
    paymentTerms,
    paymentMethods,
    tax,
    billingUnavailable,
    seo,
  };
}

export default function CompanyLocationPage() {
  const {
    location,
    shippingAddress,
    billingAddress,
    permissions,
    pendingApproval,
    contactRoleOptions,
    paymentTermsOptions,
    companyName,
    contacts,
    paymentTerms,
    paymentMethods,
    tax,
    billingUnavailable,
  } = useLoaderData<typeof loader>();

  const payNowOnly = location.buyerExperienceConfiguration?.payNowOnly;

  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-8">
      <Link
        to="/account/company"
        prefetch="intent"
        className="text-sm font-medium text-slate-500 no-underline hover:text-navy"
      >
        ‹ {companyName ?? 'Company'}
      </Link>

      <CompanyBreadcrumb path={`/account/company/${location.name}`} />

      <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-navy">
        {location.name}
      </h1>
      {companyName ? (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
          <span aria-hidden="true">🏢</span>
          {companyName}
        </p>
      ) : null}

      {pendingApproval ? (
        <p className="mt-6 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This company is awaiting review. You can see everything here, but
          changes are disabled until it&apos;s approved.
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <LocationAddressCard
          title="Shipping Address"
          addressType="SHIPPING"
          address={shippingAddress}
          formattedAddress={location.shippingAddress?.formattedAddress ?? null}
          emptyLabel="No shipping address on file"
          canEdit={permissions.shippingAddress}
        />

        <LocationAddressCard
          title="Billing Address"
          addressType="BILLING"
          address={billingAddress}
          formattedAddress={location.billingAddress?.formattedAddress ?? null}
          emptyLabel="No billing address on file"
          canEdit={permissions.billingAddress}
        />

        <LocationTaxCard
          taxId={tax.taxId ?? null}
          taxExempt={tax.taxExempt ?? null}
          canEdit={permissions.location}
          unavailable={billingUnavailable}
        />

        <LocationPaymentTermsCard
          terms={paymentTerms}
          options={paymentTermsOptions}
          payNowOnly={payNowOnly ?? null}
          canEdit={permissions.location}
        />
        <CompanyCard
          title="Payment Methods"

        >
          {paymentMethods.length ? (
            <ul className="divide-y divide-slate-100">
              {paymentMethods.map((method) => (
                <li
                  key={method.id}
                  className="flex items-center gap-3 px-4 py-3 text-sm"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50"
                  >
                    💳
                  </span>
                  <span>
                    <span className="block font-semibold text-slate-900">
                      {method.label}
                    </span>
                    {method.detail ? (
                      <span className="block text-xs text-slate-500">
                        {method.detail}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-3 px-4 py-4 text-sm">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50"
              >
                💳
              </span>
              <span className="text-slate-500">
                {billingUnavailable
                  ? "Couldn't load payment methods — the backend is unreachable."
                  : 'No payment methods added'}
              </span>
            </div>
          )}
        </CompanyCard>
      </div>

      <CompanyCard
        title="Customers"
        count={contacts.length}
        className="mt-6"
        action={
          permissions.contacts ? (
            <AddContactDialog
              roleOptions={contactRoleOptions}
              trigger={(open, isBusy) => (
                <button
                  type="button"
                  onClick={open}
                  disabled={isBusy}
                  className="rounded bg-navy px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {isBusy ? 'Adding…' : '+ Add Customer'}
                </button>
              )}
            />
          ) : null
        }
      >
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th scope="col" className="px-4 py-2">
                Name
              </th>
              <th scope="col" className="px-4 py-2">
                Email
              </th>
              <th scope="col" className="px-4 py-2">
                Role
              </th>
              {permissions.contactRoles ? (
                <th scope="col" className="px-4 py-2 text-right">
                  <span className="sr-only">Change role</span>
                </th>
              ) : null}
              {permissions.contacts ? (
                <th scope="col" className="px-4 py-2 text-right">
                  <span className="sr-only">Remove</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {contacts.map((contact) => (
              <tr key={contact.id}>
                <td className="px-4 py-3">
                  <span className="flex items-center gap-2.5">
                    <InitialsBadge
                      value={contact.name ?? contact.email ?? '?'}
                      shape="circle"
                    />
                    <span className="text-sm font-semibold text-slate-900">
                      {contact.name ?? 'Unnamed contact'}
                      {contact.isViewer ? (
                        <span className="ml-1 font-normal text-slate-500">
                          (you)
                        </span>
                      ) : null}
                    </span>
                  </span>
                </td>
                <td className="px-4 py-3 text-sm text-slate-600">
                  {contact.email ?? '—'}
                </td>
                <td className="px-4 py-3">
                  {contact.role ? (
                    <span className="inline-block rounded bg-blue-50 px-2 py-0.5 font-mono text-xs text-blue-700">
                      {contact.role}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                {permissions.contactRoles || permissions.contacts ? (
                  <td className="px-4 py-3 text-right" colSpan={2}>
                    <LocationContactActions
                      contactId={contact.id}
                      contactLabel={contact.name ?? contact.email ?? 'This customer'}
                      roleAssignmentId={contact.roleAssignmentId}
                      currentRoleId={contact.roleId}
                      roleOptions={contactRoleOptions}
                      canChangeRole={
                        permissions.contactRoles && !contact.isViewer
                      }
                      canRemove={permissions.contacts && !contact.isViewer}
                    />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </CompanyCard>
    </div>
  );
}
