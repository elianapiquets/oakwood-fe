import {useState} from 'react';
import type {UseFormReturn} from 'react-hook-form';

import {Checkbox, Form} from '~/components/ui';
import {CompanyCard} from '~/components/Account/company/CompanyCard';
import {LOCATION_ADMIN_ROLE} from '~/lib/b2bRoles';
import {
  AddressDialog,
  formatAddressLines,
  type AddressValues,
} from '~/components/Address';
import {
  NO_PAYMENT_TERMS,
  ORDER_SUBMISSION_OPTIONS,
  TAX_SETTING_OPTIONS,
  type PaymentTermsOption,
} from './constants';

/**
 * A saved address, or a button to add one. A location has exactly one shipping
 * and one billing address, so saving replaces rather than appends.
 */
function AddressSummary({
  address,
  emptyLabel,
  onEdit,
}: {
  address: AddressValues | null;
  emptyLabel: string;
  onEdit: () => void;
}) {
  if (!address) {
    return (
      <button
        type="button"
        onClick={onEdit}
        className="flex w-full items-center gap-2 rounded border border-dashed border-slate-300 px-3 py-3 text-left text-sm text-slate-600 hover:bg-slate-50"
      >
        + {emptyLabel}
      </button>
    );
  }

  return (
    <div className="flex items-start justify-between gap-4 rounded border border-slate-200 px-3 py-3">
      <div className="text-sm text-slate-700">
        {formatAddressLines(address).map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="text-sm text-navy underline"
      >
        Edit
      </button>
    </div>
  );
}

/**
 * The addresses, held outside the location's `useForm`.
 *
 * `FormController` resolves errors with a flat `formState.errors[name]` lookup,
 * so a nested path like `shippingAddress.address1` would never find its message.
 * The address dialog validates with its own form instead, and the values live
 * here.
 *
 * A hook rather than internal state so the *parent* owns the values — whichever
 * page submits needs to read them — without threading six props.
 */
export function useLocationAddresses() {
  const [shippingAddress, setShippingAddress] = useState<AddressValues | null>(
    null,
  );
  const [billingAddress, setBillingAddress] = useState<AddressValues | null>(
    null,
  );
  const [billingSameAsShipping, setBillingSameAsShipping] = useState(true);
  const [openDialog, setOpenDialog] = useState<'shipping' | 'billing' | null>(
    null,
  );
  const [addressError, setAddressError] = useState<string | null>(null);

  return {
    shippingAddress,
    setShippingAddress,
    billingAddress,
    setBillingAddress,
    billingSameAsShipping,
    setBillingSameAsShipping,
    openDialog,
    setOpenDialog,
    addressError,
    setAddressError,
  };
}

export type LocationAddressState = ReturnType<typeof useLocationAddresses>;

/**
 * Validates the addresses the way Shopify will, before a round trip.
 * Returns an error message, or null when they're fine.
 */
export function validateAddresses(addresses: LocationAddressState): string | null {
  if (!addresses.shippingAddress) return 'A shipping address is required.';

  if (!addresses.billingSameAsShipping && !addresses.billingAddress) {
    return 'Add a billing address, or tick "Billing address is same as shipping address".';
  }

  return null;
}

/** Appends the addresses to a submission, one JSON blob each. */
export function appendAddresses(
  formData: FormData,
  addresses: LocationAddressState,
): void {
  formData.append(
    'shippingAddress',
    JSON.stringify(addresses.shippingAddress),
  );
  formData.append(
    'billingSameAsShipping',
    String(addresses.billingSameAsShipping),
  );
  if (!addresses.billingSameAsShipping && addresses.billingAddress) {
    formData.append('billingAddress', JSON.stringify(addresses.billingAddress));
  }
}

/**
 * Every field of a company location, as the cards Shopify's admin uses.
 *
 * Shared by create-location and create-company, so a location field is defined
 * once. The enclosing `<Form>` and the submit button belong to the caller.
 *
 * Hints live *outside* their `Form.Item`: an Item forwards the injected field
 * props to every element child, so a bare `<p>` inside one would receive
 * `errormessage`, `onChange` and friends as DOM attributes.
 */
export function LocationFields({
  methods,
  paymentTermsOptions,
  contactEmail,
  addresses,
}: {
  methods: UseFormReturn<any>;
  paymentTermsOptions: PaymentTermsOption[];
  /** The signed-in customer, who is assigned to the new location. */
  contactEmail?: string | null;
  addresses: LocationAddressState;
}) {
  const {
    shippingAddress,
    setShippingAddress,
    billingAddress,
    setBillingAddress,
    billingSameAsShipping,
    setBillingSameAsShipping,
    openDialog,
    setOpenDialog,
    addressError,
    setAddressError,
  } = addresses;

  const paymentTermsItems = [
    {value: NO_PAYMENT_TERMS, label: 'No payment terms'},
    ...paymentTermsOptions.map(({id, name}) => ({value: id, label: name})),
  ];

  return (
    <>
      <CompanyCard title="Shipping address">
        <div className="flex flex-col gap-3 px-4 py-4">
          <AddressSummary
            address={shippingAddress}
            emptyLabel="Add address"
            onEdit={() => setOpenDialog('shipping')}
          />

          <label
            htmlFor="billingSameAsShipping"
            className="flex items-center gap-2 text-sm text-slate-700"
          >
            <Checkbox
              id="billingSameAsShipping"
              checked={billingSameAsShipping}
              onCheckedChange={(checked) => {
                setBillingSameAsShipping(checked);
                setAddressError(null);
              }}
            />
            Billing address is same as shipping address
          </label>

          {billingSameAsShipping ? null : (
            <div className="flex flex-col gap-2 border-t border-slate-100 pt-3">
              <span className="text-sm font-medium text-slate-900">
                Billing address
              </span>
              <AddressSummary
                address={billingAddress}
                emptyLabel="Add billing address"
                onEdit={() => setOpenDialog('billing')}
              />
            </div>
          )}

          {addressError ? (
            <p role="alert" className="text-xs text-red-600">
              {addressError}
            </p>
          ) : null}
        </div>
      </CompanyCard>

      <AddressDialog
        open={openDialog === 'shipping'}
        onOpenChange={(next) => setOpenDialog(next ? 'shipping' : null)}
        title={
          shippingAddress ? 'Edit shipping address' : 'Add shipping address'
        }
        value={shippingAddress}
        onSave={(address) => {
          setShippingAddress(address);
          setAddressError(null);
        }}
      />

      <AddressDialog
        open={openDialog === 'billing'}
        onOpenChange={(next) => setOpenDialog(next ? 'billing' : null)}
        title={billingAddress ? 'Edit billing address' : 'Add billing address'}
        value={billingAddress}
        onSave={(address) => {
          setBillingAddress(address);
          setAddressError(null);
        }}
      />

      <CompanyCard title="Location details" className="mt-6">
        <div className="flex flex-col gap-4 px-4 py-4">
          <div className="flex flex-col gap-1.5">
            <Form.Item name="name">
              <Form.Label label="Location name" colon={false} required />
              <Form.Input id="name" placeholder="Midtown" />
              <Form.Error />
            </Form.Item>
            <p className="text-xs text-slate-500">
              Used by customers to identify which location an order is for.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Form.Item name="externalId">
              <Form.Label label="Location ID" colon={false} />
              <Form.Input id="externalId" />
              <Form.Error />
            </Form.Item>
            <p className="text-xs text-slate-500">
              Optional. Your own reference for this location — leave blank if
              you don&apos;t use one.
            </p>
          </div>
        </div>
      </CompanyCard>

      {/* Read-only. Shopify creates a location with no contacts, and a location
          with no contacts is invisible to the person who made it — so the
          creator is assigned automatically. Saying so here means the assignment
          isn't a surprise. Choosing other customers comes later. */}
      <CompanyCard title="Customers" className="mt-6">
        <div className="flex flex-col gap-2 px-4 py-4">
          <p className="text-sm text-slate-700">
            You&apos;ll be added to this location as{' '}
            <span className="font-semibold">{LOCATION_ADMIN_ROLE}</span>.
          </p>
          {contactEmail ? (
            <p className="text-sm text-slate-500">{contactEmail}</p>
          ) : null}
          <p className="text-xs text-slate-400">
            Other customers can be added to the location after it&apos;s
            created.
          </p>
        </div>
      </CompanyCard>

      <CompanyCard title="Payment terms" className="mt-6">
        <div className="px-4 py-4">
          <Form.Item name="paymentTermsTemplateId">
            <Form.Select
              id="paymentTermsTemplateId"
              options={paymentTermsItems}
            />
            <Form.Error />
          </Form.Item>
        </div>
      </CompanyCard>

      <CompanyCard title="Checkout" className="mt-6">
        <div className="flex flex-col gap-5 px-4 py-4">
          <Form.Item name="editableShippingAddress">
            <Form.Checkbox
              heading="Ship to address"
              label="Allow customers to ship to any one-time address"
            />
            <Form.Error />
          </Form.Item>

          <Form.Item name="orderSubmission">
            <Form.RadioGroup
              label="Order submission"
              options={ORDER_SUBMISSION_OPTIONS}
            />
            <Form.Error />
          </Form.Item>
        </div>
      </CompanyCard>

      <CompanyCard title="Tax details" className="mt-6">
        <div className="flex flex-col gap-4 px-4 py-4">
          <Form.Item name="taxRegistrationId">
            <Form.Label label="Tax ID" colon={false} />
            <Form.Input id="taxRegistrationId" />
            <Form.Error />
          </Form.Item>

          <Form.Item name="taxSetting">
            <Form.Label label="Tax settings" colon={false} />
            <Form.Select id="taxSetting" options={TAX_SETTING_OPTIONS} />
            <Form.Error />
          </Form.Item>
        </div>
      </CompanyCard>
    </>
  );
}
