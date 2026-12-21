# Distribution rights by product, customer and use

Design for [#945](https://github.com/openwatersio/stillwell/issues/945). It builds on [A rights record for each source](source-rights.md), which says what each provider permits. Approval of this plan authorizes no production grant, no restricted source and no change to what the open API serves.

## Intent

A provider can let Stillwell serve selected customers while keeping its files out of the public archive, and a customer can be allowed one use of a product and not another. Two booleans carry terms today. `license.redistribution` picks the [store](../../src/store/stores.ts) and each station's `commercial_use` gates the [open API](../../src/api/handler.ts). Neither says who may receive a product or what they may do with it.

The source rights work records, for each source, what its provider permits. This plan covers what Stillwell grants its own recipients on top of those records, and the decision that answers each request.

## Goals

- One decision function answers: may this recipient, with this key, do this action with this product from these stations over this observation period, at this time, and under which grant and record versions and duties.
- Customer grants are versioned ODRL 2.2 agreements in the same closed profile as the rights records, which Stillwell validates and evaluates itself.
- A customer grant never exceeds the terms or finding record it rests on, and a decision record never backs one.

## Non-goals

- Payment processing, billing, token issuance and rate limits. Open Waters accounts hold a caller's identity, plan and keys, and revoke a key. Stillwell checks a token as [aiscast](https://github.com/openwatersio/aiscast) does and issues none.
- A general ODRL or JSON-LD processor. The profile is a closed subset and anything outside it is refused.
- Negotiating with any agency, adding a restricted source, or changing any source's `commercial_use` or `redistribution`.
- Tidal currents. [Their plan](current-observations.md) pins grant versions in its own records and reuses this decision function.

## Anti-goals

- A paid grant that switches on public access, or moves anything into the public store.
- A private grant, customer identity, commercial term or grant reference appearing in a public file, index, cache key visible to another caller, error message or log shipped outside the private scope.
- An unknown term treated as permission.
- A purpose a caller states for itself.

## Constraints

- Everything in the public bucket downloads directly, so restricted material and grants live only under a separate root. `storeOfSource` already refuses overlapping roots.
- The open API takes `(method, url)` and has no caller. The API Worker is reachable only through the gateway's service binding. Its response cache is shared by all callers and its responses are `public`.
- No relational store holds metadata. State is Parquet and JSON in the store, and store-writing changes carry a read-back `check`.
- No source bars republishing today, no fit mixes sources, and predictions and bulk exports are not served. Acceptance tests use synthetic fixtures over existing water levels.
- `license.redistribution`, `commercial_use`, station exceptions, credits, notices and withholding keep their meaning and their readers.

## Approaches

1. **Extend the booleans.** Add fields such as `customers` and `export` to source metadata. Cheap, but customer identities would sit in public adapter code, there is no version, evidence or revocation, and each new use adds a field. Rejected.
2. **A grant format of Stillwell's own beside the rights records.** Customer grants in a schema separate from ODRL. Simple to read, but every constraint the rights records use would be defined twice, and checking a grant against its upstream would mean translating between the two. Rejected.
3. **Customer grants that rest on the rights records, evaluated by a small pure module.** Each grant names the terms and finding records behind it, is written in the same vocabulary, and is refused by a validator wherever the evaluator does not implement a term. Chosen.

## The system

### Grants and authority

Documented in [Customer grants and decisions](../rights-decisions.md).

- **Upstream** is a source's rights records. The provider's rules supply authority: a terms record's rules for everyone and a finding record's rules for Stillwell alone. A decision record holds the maintainers' own position and never backs a grant to anyone else, though its prohibitions bind every grant.
- **Parties.** A customer grant has Stillwell as assigner and, as assignee, an Open Waters account named by the account's owner ID: the random ID an account keeps until it closes, which stays the same when its tokens change and when a person's account becomes an organization's. An owner ID is private, as a grant is.
- **Key classes.** An account holds several API keys, and each key attests one use when it is made. A research key is made by its holder declaring that the key is used for research only. A commercial key is made by a confirmed card payment. An anonymous key is the default every caller has, given out without an account, sometimes behind the API on the caller's behalf and sometimes asked for up front. A grant's assignee is either one account or a key class, `urn:openwaters:keys:research` or `urn:openwaters:keys:commercial`, and a class grant covers every key of that class. A research mirror is one grant to the research class. No grant names the anonymous class: an anonymous key gets the open API's answer.
- **Rules** use the grammar of the terms records: actions, targets with `origin`, constraints with `predictionHorizon` and `stationCount`, and duties. A grant's rules carry no evidence; the grant itself is the record. Its duties are conditions of use, never only requested.
- **Validation.** A grant is validated before it can be activated. Unknown keys, actions, operands, operators, products or parties are refused by name. Each permission must rest on one terms or finding record named in `restsOn` that permits the action, permits `grantUse` or `distribute` for it, and for a product Stillwell computes permits `fit`, with constraints at least as wide and every required duty carried. A `restsOn` entry naming a decision record is refused. A grant for a source whose `redistribution` is true is valid and changes nothing public.

### Decision

`decide(request, registry, now)` is pure. The request names recipient, key class, action, product, origin, stations, observation range, predicted range and optional territory. The purpose is the one the caller's key attests, never one the caller states: a research key's requests are `research`, a commercial key's are `commercial`, and no key attests `navigation`. The answer is `permit`, `deny` or `open`, the grant and record versions that determined it, the duties that carry forward, the instant the answer stops holding (the earliest change to anything read for it: an expiry, a later start, a revocation), and reasons an operator can read.

- A prohibition beats a permission. Absence is denial under a private grant.
- A revoked or expired grant permits nothing from its revocation or expiry instant.
- A product built from several stations or sources needs every contributing grant to permit both the processing action and the requested use. Duties are the union. Credits are never dropped.
- A range that leaves the covered observation period, a prediction past the horizon, more stations than the count allows, or a request at a time outside the authorized period is denied whole. The reason names the limit so the caller can ask again. A silently clipped series would look complete.
- Sources with no private grant fall through to today's rules untouched: the public store, `commercial_use` and withholding.

### Registry

Grants are immutable JSON files, one per version, under a `grants/` root that `storeOfSource`'s overlap check extends to: never inside or equal to the public store. A revocation is a new file naming the grant and the instant. Nothing is edited in place. The terms and decision records come from the adapters' directories; finding records are private and live beside the grants. `ingest grants register|audit|withdraw` validates, writes and reads back. `audit` lists what each recipient can do and why, for operators only.

### Enforcement

- **Two revocations.** Accounts revoke a key, replace a token or close an account, and Stillwell then refuses that token. Stillwell revokes a grant, and the owner's valid token then gets the open API's answer. Neither stands in for the other.
- **Freshness.** The Worker keeps the last accounts feed and the last set of grants it read, and uses each for up to five minutes past a failed reload, the limit aiscast gives the feed. Past that, private grants permit nothing and the open path carries on. A revoked key, a replaced token and a revoked grant it has read stay refused however old the copy is. Nothing missing ever means permitted.
- **Tokens.** A caller sends the token aiscast mints for an Open Waters account's key, `ak1.<claims>.<signature>`, as `Authorization: Bearer`. The gateway passes the request through unchanged. The Worker verifies the Ed25519 signature against the issuers' public keys it is configured with, checks the expiry, and refuses a subject the accounts feed lists as revoked, or a token issued before its key's replacement. The feed maps the token's key to its account's owner ID and to the key's class. A key the feed lists under two accounts maps to neither. A token that fails any check is refused with 401 and never falls back to the open answer, so a caller learns its token is bad.
- **API.** `apiHandler` takes an optional recipient: the owner ID and key class the Worker resolved. A request with no token, or with an anonymous key, gets the open answer, 451 included. An anonymous key adds only per-request controls such as rate limits. With a recipient, the handler asks `decide` before reading, and again on every cache hit.
- **Caches.** A response decided under a grant is `private`, is keyed by recipient and grant versions, and never outlives the decision's expiry. The shared key and the last-good copy hold only open responses. A revocation changes the grant versions, so old keys stop matching.
- **Catalogues and files.** Restricted stations get their own catalogue under the restricted root. Public `stations.parquet`, `sources.json`, `errata.json` and checks files never list them. Direct object access is refused by the bucket being private, and exports ask `decide` per file.
- **Usage.** Each granted delivery appends a record of grant version, key, owner, product, period and count, keyed by a request ID so a retry counts once. Usage is tallied per key and billing period, which is what a commercial key is charged on and what a provider's share is worked out from. A report script totals usage per upstream record and applies synthetic revenue-share terms.

### Order of work

Each step is a pull request that passes `npm run check` on its own, after the source rights profile and its reader.

1. The grant reader, the authority check, `decide`, synthetic fixtures and their documentation. No behaviour changes.
2. The registry and the `grants` commands, with the root-overlap check and read-back.
3. Token verification and the accounts feed reader, then API and cache enforcement behind the optional recipient, with the acceptance tests from the issue, and the revocation window in the [terms guide](../../site/src/content/docs/docs/guides/terms.mdx).
4. Restricted catalogue and export checks.
5. Usage records and the provider report.

## Calls this plan makes

- **Surfaces.** No new delivery surface is built. Every API read is the action `deliverApi`. Predictions, bulk export and offline storage get guards that ask `decide` and tests at that level, so the customer who may receive predictions and may not export observations is shown through `decide` and the guards. `display`, `storeOffline` and territory are terms the customer grant records and `decide` evaluates when a request states them. The gateway supplies only the recipient and the key class.
- **Production wiring.** Grants, restricted catalogues and usage reach the handler through injected loaders and a recorder. Tests use directories and SQLite, as the API tests do. Binding a restricted bucket and a private usage database to the Worker waits for the first real grant.
- **Usage.** A record counts one request and the values delivered, and carries the same privacy bar as a grant.
- **Duties.** `report`, `delete`, `refresh`, `compensate` and `obtainConsent` are Stillwell's obligations to the provider. `decide` returns them, `audit` lists the ones falling due, and a customer receives them as terms. No purge job exists while no restricted data does.

## Decided

- **A grant can widen the open API's answer.** A grant can permit a named recipient a station the open API refuses for `commercial_use`, such as a research user and a research-only record. It can never permit a withheld record, and a prohibition never narrows what anyone can download from the public store.
- **A revocation takes effect within five minutes.** The Worker reloads grants every minute, and a response decided under a grant is cached for no more than five. Stillwell's published terms state this window, and so does the [decisions documentation](../rights-decisions.md#revocation), so a provider knows it before it grants anything.
- **Tokens and checks are aiscast's.** Stillwell verifies the same tokens against the same issuers and reads the same accounts feed for owners, revoked keys and replaced tokens. The gateway stays a pass-through, and responses decided under a grant are `private`, so nothing between the Worker and the caller stores them. The feed is read with a credential of Stillwell's own.
- **A key attests its use.** Purpose comes from the class of the key a request carries, recorded when the key was made, and a grant can name a class of keys as its recipient. Stillwell's terms tell providers that a research key rests on its holder's declaration and a commercial key on a payment.
- **A decision record serves Stillwell alone.** It lets Stillwell serve a source where the provider has not answered, and it gives way to the owner. It never backs a grant to a customer, so a customer's rights always trace to something the provider published or agreed. Its prohibitions still bar every grant.

## Needed from accounts

- Several keys per account for the water-levels service, each with a class of `anonymous`, `research` or `commercial`.
- The declaration behind a research key and the payment behind a commercial key, recorded with the terms version and the time.
- Each key's class in the feed, beside the owner it belongs to.
- Usage per key and billing period reaching billing, and the fees each key paid per period reaching the provider report.

## Left to the builder

File and function names, the JSON layout of the registry, and how fixtures are organised in `test/`.
