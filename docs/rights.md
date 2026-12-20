# Distribution rights profile

How a grant of rights to data is written and read, and why each choice was made. [`src/rights/`](../src/rights/) holds the code: the vocabulary ([`vocabulary.ts`](../src/rights/vocabulary.ts)), the context file ([`v1.jsonld`](../src/rights/v1.jsonld)), the grant reader ([`grant.ts`](../src/rights/grant.ts)), the authority check ([`authority.ts`](../src/rights/authority.ts)) and the decision ([`decide.ts`](../src/rights/decide.ts)). The [design](plans/distribution-rights.md) says what the system is for.

The profile is a closed subset of [W3C ODRL 2.2](https://www.w3.org/TR/odrl-model/). It is not a general ODRL or JSON-LD processor. Anything the profile does not define is refused by name, and nothing missing is read as permitted.

The profile is `https://stillwell.openwaters.io/ns/rights/v1`. Its context file ships in this repository and is never fetched.

## What a grant is

A grant says who may do what with which data, when, and what they owe for it. There are two kinds.

- **An `Agreement`** is private. It has an assigner and an assignee, and exactly one of them is Stillwell, `urn:stillwell:party:stillwell`. A provider grant has the provider as assigner and Stillwell as assignee. A customer grant has Stillwell as assigner and an Open Waters account as assignee, and names in `restsOn` the provider grants it rests on. A provider party looks like `urn:stillwell:party:example-agency`, and an account like `urn:openwaters:account:example-customer-a`.
- **A `Set`** is public. It records the terms a source publishes for itself. Its assigner is a provider party, and it has no assignee and no `restsOn`. A customer grant may rest on a `Set`.

A grant's `uid` is a `urn:stillwell:` URN that includes its version, so a new version is a new grant.

## The shape of a grant

This is the first permission of the provider grant in [`test/fixtures/rights/provider.jsonld`](../test/fixtures/rights/provider.jsonld). The other permissions in that file repeat its shape with another action.

```json
{
  "@context": [
    "http://www.w3.org/ns/odrl.jsonld",
    "https://stillwell.openwaters.io/ns/rights/v1.jsonld"
  ],
  "@type": "Agreement",
  "uid": "urn:stillwell:grant:example-agency:1",
  "profile": "https://stillwell.openwaters.io/ns/rights/v1",
  "assigner": "urn:stillwell:party:example-agency",
  "assignee": "urn:stillwell:party:stillwell",
  "restsOn": [],
  "revocationWithin": "PT5M",
  "permission": [
    {
      "action": "deliverApi",
      "target": {
        "source": "example-restricted",
        "product": ["levels", "predictions"],
        "observationPeriod": {
          "from": "2000-01-01T00:00:00Z",
          "to": "2020-01-01T00:00:00Z"
        }
      },
      "constraint": [
        {
          "leftOperand": "dateTime",
          "operator": "gteq",
          "rightOperand": "2026-01-01T00:00:00Z"
        },
        {
          "leftOperand": "dateTime",
          "operator": "lt",
          "rightOperand": "2027-01-01T00:00:00Z"
        },
        {
          "leftOperand": "purpose",
          "operator": "isAnyOf",
          "rightOperand": ["commercial", "research"]
        }
      ],
      "duty": [
        {
          "action": "attribute",
          "text": "Example Agency"
        }
      ]
    }
  ],
  "prohibition": []
}
```

- `@context` is exactly the two entries shown, and `profile` is the profile's IRI.
- `revocationWithin` is optional. It is an ISO 8601 duration and no shorter than `PT5M`.
- `permission` and `prohibition` are arrays of rules. A rule has one `action`, a `target`, optional `constraint`s and, on a permission only, `duty` entries.

## Actions

An action is one of ODRL's five or one of the profile's six. Each profile action is included in an ODRL action, so a permission for the broader action covers the narrower one: a `distribute` permission covers `publish`, and no permission for `publish` covers `distribute`.

| Action                 | Included in  | What it means in Stillwell                               |
| ---------------------- | ------------ | -------------------------------------------------------- |
| `derive`               | none         | Compute a new product from the data.                     |
| `display`              | none         | Show the data to a person.                               |
| `distribute`           | none         | Pass the data to others.                                 |
| `reproduce`            | none         | Copy the data.                                           |
| `grantUse`             | none         | Let a customer use the data, on terms inside this grant. |
| `fit`                  | `derive`     | Fit harmonic constants to a station's levels.            |
| `publish`              | `distribute` | Put the data in the public archive.                      |
| `deliverApi`           | `distribute` | Deliver the data through the authenticated API.          |
| `bulkExport`           | `distribute` | Deliver the data as files in bulk.                       |
| `distributeDerivative` | `distribute` | Pass on a product computed from the data.                |
| `storeOffline`         | `reproduce`  | Keep a copy for use without a connection.                |

## Targets and dates

A `target` names a `source` and narrows it. Every narrowing is optional, and an absent one covers everything.

- `station` and `deployment` are non-empty lists of station and deployment IDs.
- `product` is a non-empty list drawn from `levels`, `extremes`, `predictions`, `fits`, `constituents` and `datums`. The last four are computed from observations rather than observed.
- `observationPeriod` is `{ "from", "to" }`, which observations the rule covers. It needs at least one of the two; an empty period is refused.

A rule has two kinds of date, and they answer different questions. `observationPeriod` says which observations are covered. A `dateTime` constraint says when the use is authorized. A grant for 2000 to 2020 observations can be authorized for use only during 2026.

Every date is a full ISO 8601 UTC date ending in `Z`, and a period is half-open: `from` is included and `to` is not. A `from` that is not before its `to` is refused.

## Constraints

A constraint is `{ "leftOperand", "operator", "rightOperand" }`. There are three operands.

| Operand    | Operators                  | Right operand                                                                                                |
| ---------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `dateTime` | `gteq`, `gt`, `lt`, `lteq` | A date. At most one lower bound and one upper bound.                                                         |
| `purpose`  | `eq`, `isAnyOf`            | One of `commercial`, `research`, `education`, `personal`, `navigation`, or a list of them.                   |
| `spatial`  | `eq`, `isAnyOf`            | An assigned ISO 3166-1 alpha-2 country code such as `CA`, or a list of them. `UK` and `ZZ` are not assigned. |

A rule has at most one `purpose` and one `spatial` constraint. A `dateTime` constraint with `gt` or `lteq` is moved by a millisecond so the bound is exclusive or inclusive as written, and two bounds that leave no time authorized are refused. A rule with no constraint is authorized at any time, for any purpose, in any territory. The operators `lt`, `lteq`, `gt` and `gteq` apply to dates only.

## Duties

A permission may carry duties.

- `attribute` and `notice` carry `text`, the credit or the notice to show.
- `report` is usage reporting to the provider.
- `delete` removes what was received, and may carry `within`, a positive ISO 8601 duration. `P0D` and `PT0S` are refused.

`text` belongs to `attribute` and `notice` only, and `within` to `delete` only. A prohibition has no duties.

## What validation refuses

`parseGrant` collects every error and returns them all. It refuses:

- an unknown key at any level, and an unknown action, operand, operator, product, purpose or duty;
- a `@context` or `profile` other than the profile's own, a `@type` other than `Agreement` or `Set`, and a `uid` that is not a `urn:stillwell:` URN;
- a party that is not Stillwell, a provider party or an account;
- an `Agreement` with no assignee, with neither party Stillwell or with both, a provider grant whose assigner is not a provider party, and a customer grant whose assignee is not an account;
- a `Set` with an assignee or `restsOn`, or an assigner that is not a provider party;
- a `revocationWithin` that is not a duration or is shorter than `PT5M`, a `delete` duty whose `within` is not a positive duration, and an `observationPeriod` with neither `from` nor `to`;
- a territory that is not an assigned ISO 3166-1 alpha-2 code;
- an empty `station`, `deployment` or `product` list, a source ID that is not lower-case letters, digits and hyphens, and a date that is not a full UTC date or not a real instant;
- a second `purpose`, `spatial`, lower `dateTime` or upper `dateTime` constraint, and an operator the operand does not allow;
- a duty on a prohibition, and a `text` or `within` on a duty that does not take it.

A grant that parses is not yet valid for a customer. `checkAuthority` also checks that a customer grant stays inside the grants it rests on, and gives every reason it does not. Each of the customer grant's permissions needs a permission in a grant it rests on that

- covers its action, target, authorized period, purposes and territories, as wide or wider;
- carries every one of its duties, with the same text and `within`;
- is matched by a `grantUse` or `distribute` permission that reaches at least as far in target, period, purposes and territories, and whose duties it also carries.

No prohibition in a grant it rests on may overlap it. A customer grant that rests on nothing, on a grant that is not in the registry or that appears there more than once, on another customer grant, or on itself is refused.

## How a decision is reached

`decide` takes a request, the registry's grants and revocations, and the time. It is pure, and anything unclear is denied. A request names the recipient, action, product, the stations (each a station or one deployment of it), the observed range, and optionally a purpose and a territory.

1. **Refuse a request that is not one.** A request with no station, a withheld station, an invalid time or an observed range that is not a range is denied.
2. **Set aside unusable grants.** A grant is revoked from its revocation instant. A customer grant is unusable if it or any grant it rests on is revoked, is not in the registry, or fails `checkAuthority`.
3. **Find the recipient's grants.** These are the customer `Agreement`s that Stillwell assigns to the recipient. A request with no recipient has none.
4. **Apply prohibitions, for each station.** A prohibition in a customer grant or in a grant it rests on that reaches the use denies the station while it is in force. For a computed product it also denies a station that a prohibition on `fit` reaches. A prohibition that starts later does not deny now and ends the decision when it starts.
5. **Find a permission, for each station.** A customer permission must cover the requested action, the station and the product, be authorized now, contain the observed range, and allow the purpose and territory. A permission in a grant behind it must do the same, and a computed product also needs a permission behind it that covers `fit` for that station and the requested product (a `fit` permission with a `product` list that lacks it does not count). A range that leaves the covered observations is denied whole, and the reason names the covered range.
6. **Combine.** If every station has a permission, the answer is `permit`. It lists the grants, the union of the duties and `until`, the earliest of the authorized periods' ends, the starts of later prohibitions and the instants of revocations not yet in force. If a station has none and no station is restricted, the answer is `open`: no private grant bears on it, and the rules for public data answer. Otherwise the answer is `deny`, with a reason for each restricted station.

A prohibition outranks a permission, and the absence of a permission under a private grant is a denial. Reasons name grants and stations and are written for an operator.

## Revocation

A revocation takes effect within five minutes. A provider reads this before granting. `decide` takes revocations as `{ grant, at }` records and treats a grant as revoked once the instant `at` has passed. `parseGrant` refuses a `revocationWithin` shorter than `PT5M`, so no grant promises less than the five minutes a provider is told.

## What is private and what is public

An `Agreement` is private: its parties, the account that holds a customer grant, the evidence behind it and any commercial term. A `Set` is public: it names a provider and states what the provider already allows everyone, and it is read like any other grant. A reason from `decide` names grants and stations, never an account.
