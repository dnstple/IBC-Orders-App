/**
 * Full order read — the single source-of-truth fetch used after every
 * webhook and manual sync. Reads Fulfillment Orders (not just the Order)
 * because an order can have multiple fulfilment groups/locations.
 */
export const ORDER_FULL_QUERY = /* GraphQL */ `
  query OrderFull($id: ID!) {
    order(id: $id) {
      id
      legacyResourceId
      name
      createdAt
      updatedAt
      cancelledAt
      closedAt
      test
      displayFinancialStatus
      displayFulfillmentStatus
      note
      tags
      email
      phone
      customAttributes { key value }
      customer { displayName defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber } }
      shippingAddress {
        name address1 address2 city province zip country phone
      }
      currencyCode
      subtotalPriceSet { shopMoney { amount currencyCode } }
      totalShippingPriceSet { shopMoney { amount } }
      totalTaxSet { shopMoney { amount } }
      totalPriceSet { shopMoney { amount } }
      totalDiscountsSet { shopMoney { amount } }
      discountCodes
      refunds {
        id
        createdAt
        note
        totalRefundedSet { shopMoney { amount } }
      }
      lineItems(first: 100) {
        nodes {
          id
          title
          variantTitle
          sku
          quantity
          currentQuantity
          unfulfilledQuantity
          requiresShipping
          customAttributes { key value }
          originalUnitPriceSet { shopMoney { amount } }
          image { url(transform: { maxWidth: 200, maxHeight: 200 }) }
        }
      }
      fulfillmentOrders(first: 20) {
        nodes {
          id
          status
          requestStatus
          fulfillAt
          deliveryMethod {
            methodType
            additionalInformation { phone instructions }
          }
          assignedLocation {
            name
            address1
            city
            zip
            location { id }
          }
          supportedActions { action }
          lineItems(first: 100) {
            nodes {
              id
              remainingQuantity
              totalQuantity
              lineItem { id }
            }
          }
        }
      }
      fulfillments(first: 20) {
        id
        status
        createdAt
        trackingInfo { number company url }
      }
      events(first: 30, sortKey: CREATED_AT, reverse: true) {
        nodes {
          id
          createdAt
          message
        }
      }
    }
  }
`;

/** Poll a shippingLabelPurchase result; once PURCHASED it carries the
 *  label's tracking and printable documents. Document URLs are re-read
 *  each time rather than stored, in case they expire. */
export const LABEL_PURCHASE_RESULT_QUERY = /* GraphQL */ `
  query LabelPurchaseResult($id: ID!) {
    node(id: $id) {
      ... on ShippingLabelPurchaseResult {
        id
        status
        errors { code message }
        shippingLabels {
          id
          trackingInfo { number company url }
          shippingDocuments { documentType format url }
        }
      }
    }
  }
`;

export const ORDERS_RECENT_QUERY = /* GraphQL */ `
  query OrdersRecent($first: Int!, $query: String, $after: String) {
    orders(first: $first, query: $query, after: $after, sortKey: CREATED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      nodes { id updatedAt }
    }
  }
`;

/**
 * Packing slip read: line items with the website's allergen metafields.
 * Keys are not symmetrical — product custom.trace_allergen (singular),
 * variant custom.trace_allergens (plural); both are read as they exist.
 */
export const ORDER_SLIP_QUERY = /* GraphQL */ `
  query OrderSlip($id: ID!) {
    order(id: $id) {
      name
      lineItems(first: 100) {
        nodes {
          title
          variantTitle
          sku
          currentQuantity
          customAttributes { key value }
          product {
            pa: metafield(namespace: "custom", key: "allergens") { value }
            pt: metafield(namespace: "custom", key: "trace_allergen") { value }
          }
          variant {
            va: metafield(namespace: "custom", key: "allergens") { value }
            vt: metafield(namespace: "custom", key: "trace_allergens") { value }
          }
        }
      }
    }
  }
`;

/** Every product on sale with both its allergen lists, for the admin's Allergen checks page. */
export const ALLERGEN_SCAN_QUERY = /* GraphQL */ `
  query AllergenScan($after: String) {
    products(first: 50, after: $after, query: "status:active", sortKey: TITLE) {
      pageInfo { hasNextPage endCursor }
      nodes {
        legacyResourceId
        title
        pa: metafield(namespace: "custom", key: "allergens") { value }
        pt: metafield(namespace: "custom", key: "trace_allergen") { value }
        variants(first: 50) {
          nodes {
            title
            va: metafield(namespace: "custom", key: "allergens") { value }
            vt: metafield(namespace: "custom", key: "trace_allergens") { value }
          }
        }
      }
    }
  }
`;

/** Gift box pieces' live allergens, by variant. */
export const SLIP_VARIANTS_QUERY = /* GraphQL */ `
  query SlipVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        legacyResourceId
        product {
          title
          pa: metafield(namespace: "custom", key: "allergens") { value }
          pt: metafield(namespace: "custom", key: "trace_allergen") { value }
        }
        va: metafield(namespace: "custom", key: "allergens") { value }
        vt: metafield(namespace: "custom", key: "trace_allergens") { value }
      }
    }
  }
`;
