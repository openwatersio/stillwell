# A rights record for each source

The first part of [#945](https://github.com/openwatersio/stillwell/issues/945): say what each source's published terms permit, action by action, with evidence. Approval of this plan changes nothing Stillwell serves and no source's `commercial_use` or `redistribution`.

## Intent

Two booleans carry a source's terms today. `license.redistribution` picks the [store](../../src/store/stores.ts) and each station's `commercial_use` gates the [open API](../../src/api/handler.ts). They cannot say that a provider allows delivery and forbids bulk copies, charges a fee, limits how far ahead a prediction may reach, or leaves a use unsettled. A record in a standard vocabulary can, and it is worth having whether or not Stillwell ever restricts anything: it tells a reader what they may do with each source and tells a maintainer where the booleans rest on thin evidence.

## Goals

- Every adapter in `src/sources/` has a public rights record with evidence for each rule.
- Each record agrees with the adapter's `commercial_use` and `redistribution`, or the disagreement is listed with its issue.
- The vocabulary can describe a source Stillwell does not carry and may never carry, so a provider's terms can be written down before anyone decides what to do about them.

## Non-goals

- Deciding who may receive what. Private grants to named recipients, the check that a grant stays inside a provider's, and enforcement in the API are [separate work](https://github.com/openwatersio/stillwell/issues/945) that reads these records. None of it is needed while every source Stillwell serves is public.
- A general ODRL or JSON-LD processor. The profile is a closed subset and anything outside it is refused.
- Negotiating with any agency or changing any adapter's values. Research that disagrees with a current value opens an issue.

## Anti-goals

- A record that copies a provider's terms. Summaries are in our own words, with the URL, the date read and a digest of the page.
- An unknown or unsettled term read as permission.
- A record read as a promise of unlimited service.

## Approaches

1. **More fields on `license`.** Cheap, but each new kind of term adds a field, and there is no place for evidence or for a use the terms leave open. Rejected.
2. **Full ODRL with a JSON-LD library.** Accepts terms nothing in Stillwell understands, and remote contexts make validation depend on the network. Rejected.
3. **A closed Stillwell profile of ODRL 2.2 with its own small reader.** Standard vocabulary a provider's counsel can read, a fixed context shipped in the repository, and a reader that refuses what it does not know. Chosen.

## The profile

Documented in [Distribution rights profile](../rights.md). A record is an ODRL `Set` assigned by the provider, with `permission` and `prohibition` rules. Each rule has one action, a target, constraints, duties and evidence.

- **Actions.** From ODRL: `derive`, `display`, `distribute`, `reproduce`, `grantUse`. Profile actions, each included in an ODRL one: `fit`, `publish`, `deliverApi`, `bulkExport`, `storeOffline`, `distributeDerivative`.
- **Targets** are a source, narrowed by `station`, `deployment`, `product`, `observationPeriod` and `origin`. `origin` separates a product the provider supplies from one Stillwell computes from the provider's observations, since a provider can license its own predictions and forbid fitting new ones.
- **Constraints.** `dateTime`, `purpose`, `spatial`, `predictionHorizon` (how far ahead a prediction may reach) and `stationCount`.
- **Duties.** `attribute`, `notice`, `report`, `delete`, `refresh` (re-fetch a series the provider revises), `compensate` (a fee or royalty is owed; the amount is never in the record) and `obtainConsent` (the provider's authorisation comes first).
- **Only what is confirmed.** A use the published terms do not settle has no rule. Absence is never permission.
- **Agreements.** Where a provider has agreed something with Stillwell that its published terms do not say, that is an ODRL `Agreement` from the provider to Stillwell in the same vocabulary. It is private and never in this repository. The published record stays what the provider tells everyone.

## Records

One record per adapter, in the adapter's directory, and every rule in it names that adapter's source.

- One rule per profile action the terms speak to, with duties and constraints.
- Evidence per rule: the terms URL, the date read, the section and a digest of the page as read.
- Station and contributor exceptions, where an adapter has them, are rules narrowed by station.
- A test derives `commercial_use` and `redistribution` from each record and fails where they differ from the adapter's metadata. A known disagreement is listed in one checked-in table, with either its issue number or a note that Stillwell holds the data under an agreement with the provider. The test fails on an unlisted disagreement, and on a listed one that no longer differs.
- The same test refuses an `Agreement` in an adapter's directory, so a private one cannot be committed beside the public record.
- A second reader checks each record against its evidence before it is committed.

The two fields keep the meaning [the schema](../../src/schema.ts) gives them. `redistribution` is whether the terms let anyone republish the data, whatever the purpose, so a non-commercial licence leaves it true. `commercial_use` is a source's default and each station's own answer, so the derivation is made per station and a station-narrowed rule changes only its stations. The derivation is written against the records, where each rule it reads has a real case to pin it.

## Rights in data and limits on the service

A record says what may be done with a provider's data. It says nothing about how much of Stillwell's service a caller may use. Stillwell may limit requests, volume and bulk transfer for any caller and any source, open licences included, so that no one's use runs up the cost of serving everyone else. The [plan](plan.md) lists rate limits as later work. A licence that forbids adding restrictions to the data, as CC BY does, governs what a recipient may do with what it has received. It does not oblige Stillwell to deliver any amount of it. Such limits belong to the API's keys and terms of use, not to a rights record.

## Order of work

Each step is a pull request that passes `npm run check` on its own.

1. The profile, its reader and the profile's documentation.
2. Records for the sources whose research agrees with the adapter, with the derivation of the two fields and its test.
3. Records for the sources where research disagrees or could not finish, each with its issue.
