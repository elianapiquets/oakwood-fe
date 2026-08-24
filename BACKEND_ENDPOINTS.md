# Endpoints served by the custom backend (Admin API)

Some things this storefront needs simply aren't in the Customer Account API. Those
go through **`oakwood-be`** (Next.js, on `:3100` in development), which holds a
Shopify **Admin API** token and exposes narrow endpoints over it.

Every call is made **server-side** from a Hydrogen loader or action, never from
the browser. Client wrappers live in [`app/lib/backend.ts`](app/lib/backend.ts).

## Authentication, and what it does not do

`app/lib/backend.ts` sends a shared `x-api-key`, enforced by `oakwood-be`'s
`middleware.ts`. That key identifies **the storefront, not a customer** — the
backend cannot tell who is asking.

**So every ownership and permission check must happen in the Hydrogen route
before it calls the backend.** The established pattern:

- the company and the customer's contact id come from the signed-in session
  (`COMPANY_QUERY`), never from a form field
- the location is re-read from the customer's own `companyContacts.locations`
  and 404s if it isn't theirs
- edit permission is re-checked in the action, not just hidden in the UI

## B2B — company and location management

None of these exist in the Customer Account API, which is read-only for company
data.

| Method | Endpoint | Used for | Admin operation |
|---|---|---|---|
| `GET` | `/api/payment-terms-templates` | payment-terms dropdown options | `paymentTermsTemplates` |
| `POST` | `/api/companies` | self-serve company creation | `companyCreate`, `companyAssignCustomerAsContact`, `companyContactAssignRole`, `metafieldsSet`, `companyDelete` (rollback) |
| `GET` | `/api/companies/[id]/contact-roles` | role options for the change-role dialog | `company.contactRoles` |
| `POST` | `/api/companies/[id]/locations` | create a location | `companyLocationCreate` + `companyContactAssignRole` |
| `GET` | `/api/company-locations/[id]/billing` | payment terms, tax and checkout settings | `companyLocation.buyerExperienceConfiguration` / `taxSettings` |
| `POST` | `/api/company-locations/[id]/address` | set shipping / billing address | `companyLocationAssignAddress` |
| `POST` | `/api/company-locations/[id]/tax` | tax id and tax-exempt flag | `companyLocationTaxSettingsUpdate` |
| `POST` | `/api/company-locations/[id]/payment-terms` | change payment terms | `companyLocationUpdate` |
| `POST` | `/api/company-locations/[id]/contacts` | add a customer, change role, remove from location | `companyContactCreate`, `companyContactAssignRole`, `companyContactRevokeRole` |

### Why each of these can't be done directly

- **Addresses** — `CompanyLocationUpdateInput` has no address fields at all;
  `companyLocationAssignAddress` is the only route.
- **Tax** — likewise absent from `CompanyLocationUpdateInput`;
  `companyLocationTaxSettingsUpdate` is dedicated to it.
- **Payment terms** — these *are* on `CompanyLocationUpdateInput`, under
  `buyerExperienceConfiguration`. That object also carries `checkoutToDraft` and
  `editableShippingAddress`, and it isn't documented whether a partial object
  merges or replaces, so the endpoint reads the current values and sends them
  back alongside.
- **Contact roles** — `Company.contactRoles` does not exist in the Customer
  Account API, so the role gids the assign mutation needs are unreachable from
  the storefront.
- **Company creation** — attaching an existing customer needs
  `companyAssignCustomerAsContact(companyId, customerId)`. `companyCreate`'s own
  `companyContact` field takes an *email* and fails with `TAKEN` for anyone
  already registered.

## Catalogue

Predates the B2B work. Each row names its caller — anything without one would be
dead, so keep this column honest.

| Method | Endpoint | Client | Called from |
|---|---|---|---|
| `GET` | `/api/products` | `fetchProducts` | home page (8 recommended) |
| `GET` | `/api/products/by-handle/[handle]` | `fetchProductByHandle` | product detail |
| `GET` | `/api/collections` | `fetchCollections` | collections index, home |
| `GET` | `/api/search` | `searchBackend` (`app/lib/search.ts`) | `/search` |
| `GET` | `/api/health` | — | liveness only |

Collection **detail** does not use the backend: `collections/$handle` and
`collections/all` both go through `loadCatalogData`.

### Removed as unused

Built and never wired up, or superseded. Deleted from both repos along with their
clients, lib functions and types:

| Endpoint | Why it went |
|---|---|
| `GET /api/collections/[handle]` | superseded by `loadCatalogData` |
| `GET /api/pages/[handle]` | `fetchPage` had no caller |
| `GET /api/products/[sku]` | never had a client at all |
| `GET /api/products?handles=` | `fetchChemistryMap` had no caller |
| `GET /api/companies` | only fed the removed company picker — `POST` remains |

## Not the backend

Two things look like they belong here but don't:

- **Address autocomplete** — [`app/routes/api.address-suggest.ts`](app/routes/api.address-suggest.ts)
  is a Hydrogen resource route, not a backend endpoint. It proxies Shopify's
  `atlas.shopifysvc.com` address service, which needs no Admin token and would
  only add a second hop through `oakwood-be`. It exists because that service
  gates on an `Origin` header that must be a `*.myshopify.com` host, which a
  browser can never send from our domain.
- **Cart, checkout, orders, products for display** — Storefront and Customer
  Account APIs, straight from Hydrogen.

## Caching

`adminFetch` in `oakwood-be/app/lib/shopify.ts` defaults to `next: {revalidate: 60}`.
Two opt-outs:

- `{mutation: true}` — writes must never be cached
- `{noCache: true}` — for mutable per-customer reads. `/billing` uses it: it's
  read immediately after a mutation changes it, and a stale value reads as a save
  that silently failed.

Invalidate-after-write was tried and **does not work here** — Next 16's
`revalidateTag` sets an expiry profile rather than purging, and the immediate
equivalent, `updateTag`, is Server-Action-only while these are Route Handlers.

## Known limitation

`companyContactSendWelcomeEmail` — the B2B access email — returns `ACCESS_DENIED`
for this app on every API version, despite the token holding both
`write_customers` and `write_companies`. In the same request cycle
`companyContactCreate`, which documents the same requirement, is authorized. So
the gate is the error's last clause, *"some operations may require additional
plan capabilities"*, not scopes. The function is kept in `shopify.ts`, unused, in
case that changes; until then the notification is sent from the Shopify admin,
and the Add Customer dialog says so.
