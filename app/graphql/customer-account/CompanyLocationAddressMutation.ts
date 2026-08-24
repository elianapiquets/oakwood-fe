// Assigning a company location's shipping / billing address.
//
// This is the *only* company write the Customer Account API offers — every other
// B2B mutation (tax settings, payment terms, contacts, company creation) is
// Admin-only and goes through `oakwood-be`. Doing it here means Shopify
// authorizes the change against the signed-in customer's own role, rather than
// the backend's shared api key plus a check of ours.
//
// Validated against live 2026-04.

export const COMPANY_LOCATION_ASSIGN_ADDRESS_MUTATION = `#graphql-customer-account
  mutation CompanyLocationAssignAddress(
    $locationId: ID!
    $address: CompanyAddressInput!
    $addressTypes: [CompanyAddressType!]!
  ) {
    companyLocationAssignAddress(
      locationId: $locationId
      address: $address
      addressTypes: $addressTypes
    ) {
      addresses {
        id
      }
      userErrors {
        field
        message
        code
      }
    }
  }
` as const;
