# Distribution rights profile

How a grant of rights to data is written and read, and why each choice was made. [`src/rights/`](../src/rights/) holds the code: the vocabulary ([`vocabulary.ts`](../src/rights/vocabulary.ts)), the context file ([`v1.jsonld`](../src/rights/v1.jsonld)), the grant reader ([`grant.ts`](../src/rights/grant.ts)), the authority check ([`authority.ts`](../src/rights/authority.ts)) and the decision ([`decide.ts`](../src/rights/decide.ts)). The [design](plans/distribution-rights.md) says what the system is for.

The profile is a closed subset of [W3C ODRL 2.2](https://www.w3.org/TR/odrl-model/): it uses ODRL 2.2's terms where ODRL has them, adds its own under a fixed context, and is read by Stillwell's own parser. It is not read by a general JSON-LD or ODRL processor, and no such processor has checked it. Anything the profile does not define is refused by name, and nothing missing is read as permitted.

The profile is `https://stillwell.openwaters.io/ns/rights/v1`. Its context file ships in this repository and is never fetched.

## What a grant is

A grant says who may do what with which data, when, and what they owe for it. There are two kinds.

- **An `Agreement`** is private. It has an assigner and an assignee, and exactly one of them is Stillwell, `urn:stillwell:party:stillwell`. A provider grant has the provider as assigner and Stillwell as assignee, and an empty `restsOn`. A customer grant has Stillwell as assigner and an Open Waters account as assignee, and names in `restsOn` at least one provider grant or `Set` it rests on. There are only these two tiers. A provider party looks like `urn:stillwell:party:example-agency`, and an account like `urn:openwaters:account:example-customer-a`.
- **A `Set`** is public. It records the terms a source publishes for itself. Its assigner is a provider party, and it has no assignee and no `restsOn`. A customer grant may rest on a `Set`.

A grant's `uid` is `urn:stillwell:grant:<slug>:<version>` for an `Agreement` and `urn:stillwell:terms:<slug>:<version>` for a `Set`. The slug is lower-case letters and digits in hyphen-separated words (`[a-z0-9]+(-[a-z0-9]+)*`), and the version is a positive integer with no leading zero, so a new version is a new grant. `restsOn` entries follow the same grammar. A customer grant's id never carries its account's id: grant ids appear in reasons, and an account is private. The account id is compared with the slug followed by the version, each with every character that is not a letter or digit removed and the rest in lower case, so account `acme_corp` is found in `urn:stillwell:grant:acme-corp:1` and account `acme2024` in `urn:stillwell:grant:acme:2024`. The check applies only when the account id has at least six letters and digits, so a short id refuses no unrelated slug.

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
- `revocationWithin` is optional. It is an ISO 8601 duration and no shorter than `PT5M`; `PT5M` itself is accepted.
- In every duration each component is at most nine digits and seconds take no fraction. A year counts as 365 days and a month as 30.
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

- `station` and `deployment` are non-empty lists of station and deployment IDs. A target with `deployment` names exactly one station, since a deployment ID belongs to its station.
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

- `attribute` and `notice` carry `text`, the credit or the notice to show, with at least one character that is not whitespace.
- `report` is usage reporting to the provider.
- `delete` removes what was received, and may carry `within`, a positive ISO 8601 duration. `P0D` and `PT0S` are refused.

`text` belongs to `attribute` and `notice` only, and `within` to `delete` only. `report` and `delete` take no `text`. A prohibition has no duties.

## What validation refuses

`parseGrant` collects every error and returns them all. It refuses:

- an unknown key at any level, and an unknown action, operand, operator, product, purpose or duty;
- a `@context` or `profile` other than the profile's own, a `@type` other than `Agreement` or `Set`, a `uid` or `restsOn` entry outside the grant id grammar, and a customer grant whose uid carries its account's id, compared as above;
- a party that is not Stillwell, a provider party or an account;
- an `Agreement` with no assignee, with neither party Stillwell or with both, a provider grant whose assigner is not a provider party or whose `restsOn` is not empty, and a customer grant whose assignee is not an account or whose `restsOn` is empty;
- a `Set` with an assignee or `restsOn`, or an assigner that is not a provider party;
- a `revocationWithin` that is not a duration or is shorter than `PT5M`, a `delete` duty whose `within` is not a positive duration, a duration component of more than nine digits or with a fraction, and an `observationPeriod` with neither `from` nor `to`;
- a territory that is not an assigned ISO 3166-1 alpha-2 code;
- an empty `station`, `deployment` or `product` list, a `deployment` without a `station` list of exactly one station, a source ID that is not lower-case letters, digits and hyphens, and a date that is not a full UTC date or not a real instant;
- a second `purpose`, `spatial`, lower `dateTime` or upper `dateTime` constraint, and an operator the operand does not allow;
- a duty on a prohibition, a `text` or `within` on a duty that does not take it, and an `attribute` or `notice` duty without visible `text`.

A grant that parses is not yet valid for a customer. `checkAuthority` also checks that a customer grant stays inside the grants it rests on, and gives every reason it does not. Each of the customer grant's permissions needs one grant it rests on that holds all of

- a permission that covers its action, target, authorized period, purposes and territories, as wide or wider, and carries every one of its duties, with the same text and `within`;
- a `grantUse` or `distribute` permission that reaches at least as far in target, period, purposes and territories, and whose duties it also carries;
- when its products include a computed one, or it names no products, a `fit` or `derive` permission whose target holds its target narrowed to the computed products, and whose authorized period contains its own. The purposes and territories of that permission are applied when a request is decided.

Permissions in two different grants never combine: a grant that permits delivery and another that permits sublicensing do not together let Stillwell sublicense delivery, and a grant that permits delivering predictions and another that permits fitting them do not together let Stillwell sublicense the predictions. A customer grant may still rest on several grants, so that different permissions rest on different ones.

No prohibition in a grant it rests on may overlap it, and neither may a prohibition on `grantUse` or `distribute` that overlaps its target, authorized period, purposes and territories, whatever its action: that prohibition takes away the right to sublicense. For a computed product, no `fit` or `derive` prohibition may overlap the permission narrowed to its computed products. A customer grant that rests on nothing, on a grant that is not in the registry or that appears there more than once, on another customer grant, or on itself is refused. A grant or registry that is not made of parsed grants gets a reason too, never an exception.

## How a decision is reached

`decide` takes a request, the registry's grants and revocations, and the time. It is pure, anything unclear is denied, and it returns a decision for any input, however malformed. A request names the recipient, action, product, the stations (each a station or one deployment of it, and whether its source is restricted), the observed range, and optionally a purpose and a territory. The observed range is the observations the use reads. For a computed product it is the range of observations the product was computed from, which the caller supplies; it is never the times the product describes.

1. **Refuse a request that is not one.** A request that is not an object, a recipient that is not a string, an action or product outside the vocabulary, a purpose outside the purpose list, a territory that is not an assigned code, no station, a station that is not an object with a string source and id, a boolean restricted flag, and if present a string deployment and a boolean withheld flag, a withheld station, a time that is not a valid instant, or an observed range that is not two valid instants in order is denied, and the reason names the value when it is a string.
   A registry that is not an object holding a list of parsed grants and a list of revocations that each name a grant is read as holding no private grant: a restricted station is denied, the others are `open`, and a reason says the registry was not read.
2. **Find the recipient's grants.** These are the customer `Agreement`s that Stillwell assigns to the recipient. A request with no recipient has none. A uid that more than one grant in the registry carries names no grant for permissions: no copy's permissions are read. A recipient's grant with such a uid is unusable, and so is a customer grant that rests on one; the reason names the uid. The prohibitions of every copy still apply, as step 4 says, so duplicating a grant can only narrow the answer. A shared uid that the request does not reach changes nothing.
3. **Set aside unusable grants.** A grant is revoked from its revocation instant. A revocation whose instant is not a valid date revokes its grant's permissions from the beginning and leaves its prohibitions in force. A customer grant is unusable if it or any grant it rests on is revoked, if a grant it rests on is not in the registry or appears there more than once, or if it fails `checkAuthority`, whose reasons the denial repeats. An unusable grant permits nothing, but its own prohibitions still apply unless it is itself revoked.
4. **Apply prohibitions, for each station.** These are the prohibitions in every unrevoked grant the recipient holds, usable or not, and in every unrevoked grant that one of those rests on, whether or not the grant resting on it is usable. A uid that more than one grant carries adds the prohibitions of every copy: every copy whose assignee is the recipient, and every copy of a uid that one of the recipient's grants rests on. Those copies count as unrevoked, since a revocation cannot be tied to one copy. A prohibition that reaches the use denies the station while it is in force. For a computed product, a prohibition on `fit` or `derive` reaches the use as well, whether it sits in the customer grant or behind it. A prohibition on `grantUse` or `distribute` in a grant behind a usable one reaches any use of the stations, products and observations it names, whatever the action. A prohibition limited to purposes matches a request that states one of them and a request that states none, and not a request that states another purpose; territories work the same way.
5. **Find a permission, for each station.** A customer permission must cover the requested action, the station and the product, be authorized now, contain the observed range, and allow the purpose and territory. One grant behind it must then hold all of: a permission that does the same; a `grantUse` or `distribute` permission that does the same for the station and product; and, for a computed product, a permission that covers `fit` for that station and the requested product (a `fit` permission with a `product` list that lacks it does not count) and that is authorized now, contains the observed range and allows the purpose and territory. Permissions in two grants behind it never combine. A range that leaves the covered observations is denied whole, and the reason names the covered range.
6. **Combine.** If every station has a permission, the answer is `permit`. It lists the customer grants and the grants behind them that supplied the permissions, the union of their duties, and `until`. If at least one station has a permission and another does not, the answer is `deny`: each restricted station without one gets its own reason, and the unrestricted ones are named in one reason that says to ask for them in a separate request, each with its own reasons when it has any, such as a prohibition that reaches it. If no station has a permission and none is restricted, the answer is `open`: no private grant bears on the request, and the rules for public data answer. Otherwise the answer is `deny`, with a reason for each restricted station.

`until` is the earliest instant after now at which anything `decide` read could change the answer: the start or end of any permission or prohibition in the recipient's grants and the grants behind them, every copy of a shared uid included, whose action relates to the use and whose target holds a requested station and product, and any revocation, not yet in force, of one of those grants. It may come earlier than the answer really changes, never later.

A prohibition outranks a permission, and the absence of a permission under a private grant is a denial. A private grant, by a permission or a prohibition, never narrows what the public rules give a station whose source is not restricted: a prohibition that reaches such a station leaves it `open`. Reasons name grants and stations and are written for an operator.

## Revocation

Stillwell stops serving under a revoked grant within five minutes of recording the revocation. A provider reads this before granting. `decide` takes revocations as `{ grant, at }` records and applies a revocation from its instant `at`: a grant is revoked at `at` and after. The five minutes are the time a decision already made can still be served. `parseGrant` refuses a `revocationWithin` shorter than `PT5M`, so no grant asks for less than the five minutes a provider is told.

## What is private and what is public

An `Agreement` is private: its parties, the account that holds a customer grant, the evidence behind it and any commercial term. A `Set` is public: it names a provider and states what the provider already allows everyone, and it is read like any other grant. A reason from `decide` names grants and stations, never an account.
