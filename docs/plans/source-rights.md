# A rights record for each source

The first part of [#945](https://github.com/openwatersio/stillwell/issues/945): say what Stillwell may do with each source, action by action, and what each statement rests on. Approval of this plan changes nothing Stillwell serves and no source's `commercial_use` or `redistribution`.

## Intent

Two booleans carry a source's terms today. `license.redistribution` picks the [store](../../src/store/stores.ts) and each station's `commercial_use` gates the [open API](../../src/api/handler.ts). They cannot say that a provider allows delivery and forbids bulk copies, charges a fee, limits how far ahead a prediction may reach, or leaves a use unsettled. A record in a standard vocabulary can, and it is worth having whether or not Stillwell ever restricts anything: it tells a reader what they may do with each source and tells a maintainer where the booleans rest on thin evidence.

## Goals

- Every adapter in `src/sources/` has a public rights record with evidence for each rule.
- Each record agrees with the adapter's `commercial_use` and `redistribution`, or the disagreement is listed.
- The vocabulary can describe a source Stillwell does not carry and may never carry, so a provider's terms can be written down before anyone decides what to do about them.

## Non-goals

- Deciding who may receive what. Private grants to named recipients, the check that a grant stays inside a provider's, and enforcement in the API are [separate work](https://github.com/openwatersio/stillwell/issues/945) that reads these records. None of it is needed while every source Stillwell serves is public.
- A general ODRL or JSON-LD processor. The profile is a closed subset and anything outside it is refused.
- Negotiating with any agency or changing any adapter's values. Research that disagrees with a current value is reviewed by the maintainers before any value changes.

## Anti-goals

- A record that copies a provider's terms, or that gives away a provider's correspondence with Stillwell.
- An unknown or unsettled term read as permission.
- A record read as a promise of unlimited service.

## Approaches

1. **More fields on `license`.** Cheap, but each new kind of term adds a field, and there is no place for evidence or for a use the terms leave open. Rejected.
2. **Full ODRL with a JSON-LD library.** Accepts terms nothing in Stillwell understands, and remote contexts make validation depend on the network. Rejected.
3. **A closed Stillwell profile of ODRL 2.2 with its own small reader.** Standard vocabulary a provider's counsel can read, a fixed context shipped in the repository, and a reader that refuses what it does not know. Chosen.

## The profile

Documented in [Rights profile](../rights.md). A record is an ODRL `Set` assigned by the provider, with `permission` and `prohibition` rules. Each rule has one action, a target, constraints, duties and evidence.

- **Actions.** From ODRL: `derive`, `display`, `distribute`, `reproduce`, `grantUse`. Profile actions, each included in an ODRL one: `fit`, `publish`, `deliverApi`, `bulkExport`, `storeOffline`, `distributeDerivative`.
- **Targets** are a source, narrowed by `station`, `deployment`, `product`, `observationPeriod` and `origin`. `origin` separates a product the provider supplies from one Stillwell computes from the provider's observations, since a provider can license its own predictions and forbid fitting new ones.
- **Constraints.** `dateTime`, `purpose`, `spatial`, `predictionHorizon` (how far ahead a prediction may reach) and `stationCount`.
- **Duties.** `attribute`, `notice`, `report`, `delete`, `refresh` (re-fetch a series the provider revises), `compensate` (a fee or royalty is owed; the amount is never in the record) and `obtainConsent` (the provider's authorisation comes first).
- **Only what is confirmed.** A use the provider has not settled has no rule from the provider. Absence is never permission.
- **Three kinds of record.** A terms record holds what the provider publishes for everyone, resting only on pages anyone can read. A decision record is Stillwell's own: what the maintainers do where a provider's pages leave a use open or the provider has not answered. A finding record holds what a provider agreed with Stillwell or said in reply; it applies to Stillwell alone, is private, and is never in this repository, which does not say whether one exists.
- **Maintainers' decisions.** Some providers publish no licence, publish pages that leave a use open, or never answer. The maintainers then decide from the best public information they have and their reading of it, as [Sources](../contributing/sources.md) describes for relayed and unlicensed data. A decision record states that, beside the public pages it rests on. It is never read as the provider's permission, and it gives way to the owner: a station comes down when its owner asks, and a refusal withholds it.
- **Evidence.** A public fact is a page anyone can read: its URL, the date read, the section and a digest. A decision or a finding gives its kind and date and nothing else, and no record cites a person, document or tracker.
- **Requested duties.** A provider can ask for a credit or a notice without making it a condition, and a record says which.
- **Checked as JSON-LD.** The profile's context is served at its URL, and the tests expand every record with an independent JSON-LD processor against it and ODRL's.

## Records

One record per adapter, in the adapter's directory, and every rule in it names that adapter's source.

- One rule per profile action the terms speak to, with duties and constraints.
- Evidence on every rule. A terms record cites public pages only.
- Station and contributor exceptions, where an adapter has them, are rules narrowed by station.
- A test derives `commercial_use` and `redistribution` from each record and fails where they differ from the adapter's metadata. A known disagreement is listed in one checked-in table. The test fails on an unlisted disagreement, and on a listed one that no longer differs.
- A second reader checks each record against its evidence before it is committed. The maintainers keep the original of every finding, and one of them checks a record that rests on it.

The two fields keep the meaning [the schema](../../src/schema.ts) gives them. `redistribution` is whether anyone may republish the data, whatever the purpose, so a non-commercial licence leaves it true. Only a terms record can make it true from the provider's side. Where the adapter's value rests on a decision record, the derivation says so. Where it rests on neither, the disagreement table lists it as held on a private basis. `commercial_use` is a source's default and each station's own answer, so the derivation is made per station and a station-narrowed rule changes only its stations. The derivation is written against the records, where each rule it reads has a real case to pin it.

## Rights in data and limits on the service

A record says what may be done with a provider's data. It says nothing about how much of Stillwell's service a caller may use. Stillwell may limit requests, volume and bulk transfer for any caller and any source, open licences included, so that no one's use runs up the cost of serving everyone else. The [plan](plan.md) lists rate limits as later work. A licence that forbids adding restrictions to the data, as CC BY does, governs what a recipient may do with what it has received. It does not oblige Stillwell to deliver any amount of it. Such limits belong to the API's keys and terms of use, not to a rights record.

## Order of work

Each step is a pull request that passes `npm run check` on its own.

1. The profile, its reader, the profile's documentation and one source's record as the worked example.
2. Terms records for the sources whose published terms settle every use they state.
3. The derivation of the two fields from a source's records, with its test.
4. Decision records for the sources whose published terms leave a use unsettled, and records for the sources where the terms conflict, as the maintainers settle each.
