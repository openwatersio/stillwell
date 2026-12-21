# Customer grants and decisions

How Stillwell grants its own recipients the use of a source's data, how each grant is checked against the source's rights records, and how a request is answered. It builds on the [rights profile](rights.md), which describes the three kinds of record: published terms, Stillwell's decisions, and findings of what a provider granted Stillwell. [`src/rights/`](../src/rights/) holds the code: the grant reader ([`grant.ts`](../src/rights/grant.ts)), the authority check ([`authority.ts`](../src/rights/authority.ts)) and the decision ([`decide.ts`](../src/rights/decide.ts)). The [design](plans/distribution-rights.md) says what the system is for.

## What a customer grant is

A customer grant is an ODRL `Agreement` from Stillwell to one recipient. It is private: its recipient, the records it rests on and any commercial term stay out of every public file.

```json
{
  "@context": [
    "http://www.w3.org/ns/odrl.jsonld",
    "https://stillwell.openwaters.io/ns/rights/v1.jsonld"
  ],
  "@type": "Agreement",
  "uid": "urn:stillwell:grant:example-licensed-api:1",
  "profile": "https://stillwell.openwaters.io/ns/rights/v1",
  "assigner": "urn:stillwell:party:stillwell",
  "assignee": "urn:openwaters:account:example-owner-a",
  "restsOn": ["urn:stillwell:terms:example-licensed:1"],
  "permission": [
    {
      "action": "deliverApi",
      "target": {
        "source": "example-licensed",
        "product": ["predictions"],
        "origin": "supplied"
      },
      "constraint": [
        { "leftOperand": "predictionHorizon", "operator": "lteq", "rightOperand": "P7D" }
      ],
      "duty": [{ "action": "attribute", "text": "Example Licensed Agency" }]
    }
  ],
  "prohibition": [{ "action": "bulkExport", "target": { "source": "example-licensed" } }]
}
```

- `assigner` is always Stillwell, `urn:stillwell:party:stillwell`.
- `assignee` is one Open Waters account, `urn:openwaters:account:<owner-id>`, or one class of API keys, `urn:openwaters:keys:research` or `urn:openwaters:keys:commercial`. No grant names the anonymous class.
- `restsOn` is a non-empty list of the records the grant rests on, none repeated: terms records, `urn:stillwell:terms:<slug>:<version>`, and finding records, whose `uid` has the same shape in the `finding` namespace. A decision record is Stillwell's own position and backs no grant, so `parseGrant` refuses a `restsOn` entry in the `decision` namespace.
- `uid` is `urn:stillwell:grant:<slug>:<version>`, with the slug and version grammar of a terms id. It never carries the account's id: grant ids appear in reasons, and an account is private. The account id is compared with the slug followed by the version, each with every character that is not a letter or digit removed and the rest in lower case, so account `acme_corp` is found in `urn:stillwell:grant:acme-corp:1`. The check applies only when the account id has at least six letters and digits.
- `permission` is a non-empty list and `prohibition` an optional list. Each rule follows the grammar of a terms record exactly (action, target with `origin`, constraints with `predictionHorizon` and `stationCount`, duties) and is read by the same reader, but carries no `evidence`, no `holder` or `by`, and no duty marked `requested`: a grant's duty is a condition of use.
- A grant to a class of keys gives every permission a `purpose` constraint that the class attests: a research grant names only `research` or `education`, a commercial grant only `commercial`.

`restsOn` is not in the public context file. It belongs to private grants, which only Stillwell's reader reads, and the context file describes rights records alone. `parseGrant` refuses anything else by name, collects every error and never throws.

## Key classes and purpose

An account holds several API keys, and each key attests one use when it is made: a research key rests on its holder's declaration that it is used for research only, and a commercial key on a confirmed payment. An anonymous key is the default every caller has, with or without an account.

A request never states its purpose. `decide` reads it from the key class: a research key's requests are `research`, a commercial key's are `commercial`. A request that carries a purpose of its own is denied. A request with an anonymous key, or with no key class, reaches no grant at all, even a grant to its account, and gets the public rules' answer.

## Authority

A grant that parses is not yet valid. `checkAuthority` checks that each customer permission rests on one record named in `restsOn`, and gives every reason it does not. Only the provider's rules supply authority: a terms record's rules for everyone, and a finding record's rules the provider gave Stillwell alone, by agreement or in reply. A decision record never does, and a grant naming one is refused. A terms record that permits a use but holds no `grantUse` or `distribute` gives Stillwell nothing to pass on, so a grant on it alone is refused; the sublicence comes from a finding. The one record must hold all of:

- a permission for the same action or one that includes it, whose target holds the customer's (source, stations, deployments, products, observation period and origin), authorized at least as long, for every purpose and territory the customer's names, with a prediction horizon and station count no smaller than the customer's. A customer permission without a horizon is not covered by one that has a horizon, when it can reach predictions; the same holds for a station count;
- a `grantUse` or `distribute` permission that reaches as far;
- for a derived product that Stillwell computes, a `fit` or `derive` permission that reaches its computed products. A permission with no `origin` covers both the provider's own product and Stillwell's, so it needs this too. A permission for the provider's own `supplied` product needs no fit, but the permission for its action must cover `supplied`.

The customer permission carries every required duty of the provider permissions it rests on: `attribute`, `notice` and `obtainConsent` with the same text, `delete` and `refresh` within at most the provider's `within`, and `report` and `compensate` as they are. A duty the provider marks `requested` asks without conditioning the permission, so the customer permission need not carry it. Permissions in two records never combine: a terms record's permission and a finding's sublicence do not add up to authority, so the finding holds the permission as well. A prohibition that overlaps the permission defeats it, and so does a prohibition on `grantUse` or `distribute` that overlaps its target, whatever its action. The prohibitions read are those of every record the grant rests on and of every decision record in the registry: Stillwell's own position never grants, but where it forbids, no grant overrides it. A prohibition limited by `predictionHorizon` or `stationCount` defeats any permission it overlaps on the other terms, whatever its limit. A grant that rests on a record missing from the registry, or present there more than once, is refused.

## How a decision is reached

`decide` takes a request, the registry's rights records of all three kinds, grants and revocations, and the time. It is pure, anything unclear is denied, and it returns a decision for any input. A request names the recipient's account, the key class, the action, the product, the origin for a derived product (Stillwell's `computed` product unless it says `supplied`), the stations (each a station or one deployment of it, and whether its source is restricted), the observed range, the predicted range for predictions, and optionally a territory.

1. **Refuse a request that is not one.** A request that is not an object, states a purpose, names an unknown key class, action, product, origin or territory, a `computed` observed product, no station or a malformed one, a withheld station, a time that is not an instant, or an observed or predicted range that is not two instants in order is denied. A registry that is not lists of parsed records, parsed grants and revocations is read as holding no grant, and a reason says so.
2. **Find the grants the request reaches.** These are the grants to the recipient's account and to the request's key class, and none for an anonymous key. A uid that more than one grant carries names no grant for permissions, and so does a record uid more than one record carries; their prohibitions still apply.
3. **Set aside what cannot be used.** A grant is revoked from its revocation instant. A revocation whose instant is not a valid date revokes the permissions from the beginning and leaves the prohibitions. A grant that is revoked, or rests on a record missing, repeated or a decision, permits nothing. Of a usable grant, only the permissions `checkAuthority` finds no problem with count.
4. **Apply prohibitions, for each station.** These are the prohibitions of every unrevoked grant the request reaches, usable or not, of every record one of them rests on, and of every decision record in the registry. For a computed product a prohibition on `fit` or `derive` reaches the use too, and a prohibition on `grantUse` or `distribute` in a record reaches any use of what it names. A prohibition limited to purposes or territories matches a request that has one of them or none. One limited by `stationCount` matches a request for at most that many stations. One limited by `predictionHorizon` matches a request for another product, a predictions request with no predicted range, and a predictions request whose range ends within the horizon, counted from now.
5. **Find a permission, for each station.** A counted customer permission must cover the action, station, product and origin, be authorized now, contain the observed range, allow the key's purpose and the territory, allow as many stations as the request names, and, for predictions, have any horizon it sets reach the end of the predicted range, counted from now. A predictions request without a predicted range is denied by a rule with a horizon. One terms or finding record behind the grant must then permit the same, permit `grantUse` or `distribute`, and for a computed product permit `fit`.
6. **Combine.** Every station permitted gives `permit`, with the grants and records that supplied it, the union of their duties, and `until`. A duty the provider marks `requested` comes back marked so. Some stations permitted and others not gives `deny`, with a reason for each restricted station and one reason naming the unrestricted ones, to be asked for separately. No station permitted and none restricted gives `open`: no grant bears on the request, and the public rules answer. Otherwise the answer is `deny`.

`until` is the earliest instant after now at which anything read could change the answer: a start or end of a related rule in the grants and records read, and a revocation not yet in force. It may come earlier than the answer really changes, never later.

A prohibition outranks a permission, and under a grant the absence of a permission is a denial. A grant never narrows what the public rules give a station whose source is not restricted: a prohibition that reaches such a station leaves it `open`. Reasons name grants, records and stations, and never an account.

## Revocation

Stillwell stops serving under a revoked grant within five minutes of recording the revocation, and its published terms tell a provider so before it grants anything. `decide` applies a revocation, `{ grant, at }`, from its instant: the grant is revoked at `at` and after. The five minutes are how long a decision already made can still be served.

A revocation names a grant, never a record. A record that leaves the registry makes every grant resting on it permit nothing, and so does replacing it with a new version, since the grants still name the old `uid`. A record that stays in the registry with narrower rules takes effect at once: authority is checked on every request. A provider withdrawing published terms is therefore handled by changing the registry, not by a revocation.
