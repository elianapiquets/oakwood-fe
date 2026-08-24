// Company overview for /account/company.
//
// `contacts` is fetched only to count the people at each location: no
// connection in this API exposes a `totalCount`.

export const COMPANY_QUERY = `#graphql-customer-account
  query CompanyOverview {
    customer {
      # The Admin-API Customer gid, which companyAssignCustomerAsContact needs
      # to attach this person to a company they create.
      id
      # Shown on the create-location page: the signed-in customer is the one
      # assigned to the new location, so naming them removes the guesswork.
      emailAddress {
        emailAddress
      }
      companyContacts(first: 1) {
        nodes {
          id
          company {
            id
            name
            externalId
            # Our own approval flag: a boolean, readable here only because its
            # definition grants customerAccount: READ. "false" blocks editing.
            approved: metafield(namespace: "custom", key: "approved") {
              value
            }
            # Customers allowed to administer the company itself — a
            # list.customer_reference, so the value is a JSON array of gids.
            # Shopify has no company-level role to use instead.
            companyAdmin: metafield(namespace: "custom", key: "company_admin") {
              value
            }
          }
          locations(first: 20) {
            nodes {
              id
              name
              shippingAddress {
                city
                zoneCode
              }
              buyerExperienceConfiguration {
                payNowOnly
              }
              contacts(first: 50) {
                nodes {
                  id
                }
              }
            }
          }
        }
      }
    }
  }
` as const;
