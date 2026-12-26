# Rights profile

How the terms a source is used under are written down and read, and why each choice was made. [`src/rights/`](../src/rights/) holds the code: the vocabulary ([`vocabulary.ts`](../src/rights/vocabulary.ts)), the context file ([`v1.jsonld`](../src/rights/v1.jsonld)), the terms reader ([`terms.ts`](../src/rights/terms.ts)) and the derivation of an adapter's two licence fields ([`derive.ts`](../src/rights/derive.ts)).

The profile is a closed subset of [W3C ODRL 2.2](https://www.w3.org/TR/odrl-model/): it uses ODRL 2.2's terms where ODRL has them, adds its own under a fixed context, and is read by Stillwell's own parser. The test suite also expands every record, the fixtures, each source's and the example below, and converts each to RDF, with an independent JSON-LD processor ([jsonld.js](https://github.com/digitalbazaar/jsonld.js)) in safe mode, against a copy of the W3C ODRL context and this profile's, and checks that the policy, its rules, actions, operands, duties and evidence expand to ODRL's IRIs or the profile's. That establishes that every term is defined and lands where intended. It does not evaluate a policy: the processor is not an ODRL evaluator, and conformance to the ODRL information model beyond expansion, such as a target being an asset IRI rather than the profile's description of a source, is not checked. Anything the profile does not define is refused by name, and nothing missing is read as permitted.

The profile is `https://stillwell.openwaters.io/ns/rights/v1`. Its context file ships in this repository, and Stillwell's parser never fetches it. A byte-identical copy is published at `https://stillwell.openwaters.io/ns/rights/v1.jsonld`, from [`site/public/ns/rights/v1.jsonld`](../site/public/ns/rights/v1.jsonld), which a test keeps in step with the original.

## Three kinds of record

A record describes what is permitted and prohibited for one source: who may do what with which data, when, and what they owe for it. Every record is an ODRL `Set`, and the namespace of its `uid` says which of three kinds it is. The kind decides who its rules are for and whose position they are, and the parsed record and each parsed rule carry both, as `kind`, and as `holder` and `by`, so a reader needs no table.

| Kind       | `uid`                                     | `assigner`   | Evidence on each rule                                              | `holder` / `by`           | Lives                               |
| ---------- | ----------------------------------------- | ------------ | ------------------------------------------------------------------ | ------------------------- | ----------------------------------- |
| `terms`    | `urn:stillwell:terms:<slug>:<version>`    | the provider | public facts only                                                  | `everyone` / `provider`   | `src/sources/<id>/rights.jsonld`    |
| `decision` | `urn:stillwell:decision:<slug>:<version>` | Stillwell    | exactly one `decision`, and any public facts                       | `stillwell` / `stillwell` | `src/sources/<id>/decisions.jsonld` |
| `finding`  | `urn:stillwell:finding:<slug>:<version>`  | the provider | at least one `agreement` or `correspondence`, and any public facts | `stillwell` / `provider`  | never in this repository            |

A provider is a provider party such as `urn:stillwell:party:example-agency`, and Stillwell is `urn:stillwell:party:stillwell`. A record whose namespace, assigner and evidence do not agree is refused.

- **Published terms** say what the provider tells everyone. A rule holds only what the provider's pages confirm; a use they do not settle is absent from the record, and an absent use is not permitted.
- **A decision record** is Stillwell's own position, the maintainers' reading of the best public information they have, made where the provider's pages leave a use open or the provider has not answered. It is not the provider's permission, and a reader deriving what the provider permits ignores it. It gives way to the owner: a station comes down when its owner asks (see [Withheld stations](contributing/sources.md#withheld-stations)).
- **A finding record** holds what a provider agreed or said to Stillwell that its pages do not. It is private, and a provider's finding record is never committed here; this repository does not say whether one exists for any source. [`test/fixtures/rights/finding-set.jsonld`](../test/fixtures/rights/finding-set.jsonld) is synthetic and the one finding record in the repository. A test reads every tracked text file of at most a mebibyte, outside `node_modules` and lockfiles, and fails if any but the fixture, this page and the two rights tests holds the text `urn:stillwell:finding:`; it also reads every such JSON and JSON-LD file with `readTerms` and fails if any but the fixture is a finding record, however its `uid` is spelled. The maintainers keep the original of every agreement and reply, and a finding is checked by a maintainer who has it.

Records of a source live beside its adapter, and their `uid` and every rule's `source` use the adapter's ID. [`src/sources/coops/rights.jsonld`](../src/sources/coops/rights.jsonld) is a worked example, read from NOAA CO-OPS's published terms alone.

A record describes one source. Every rule's `target` names the same `source`, and the parsed record carries it as `source`; a provider that publishes several sources has a record for each. A record holds at least one permission or prohibition.

In a `uid`, the slug is lower-case letters and digits in hyphen-separated words (`[a-z0-9]+(-[a-z0-9]+)*`), and the version is a positive integer with no leading zero, so a revision is a new record.

## The shape of a record

```json
{
  "@context": [
    "http://www.w3.org/ns/odrl.jsonld",
    "https://stillwell.openwaters.io/ns/rights/v1.jsonld"
  ],
  "@type": "Set",
  "uid": "urn:stillwell:terms:example-agency:1",
  "profile": "https://stillwell.openwaters.io/ns/rights/v1",
  "assigner": "urn:stillwell:party:example-agency",
  "permission": [
    {
      "action": "deliverApi",
      "target": {
        "source": "example-agency",
        "product": ["levels", "predictions"],
        "observationPeriod": {
          "from": "2000-01-01T00:00:00Z"
        }
      },
      "constraint": [
        {
          "leftOperand": "purpose",
          "operator": "isAnyOf",
          "rightOperand": ["research", "education"]
        }
      ],
      "duty": [
        {
          "action": "attribute",
          "text": "Example Agency"
        }
      ],
      "evidence": [
        {
          "url": "https://example.org/agency/licence",
          "readOn": "2026-11-02",
          "section": "Reuse"
        }
      ]
    }
  ],
  "prohibition": [
    {
      "action": "bulkExport",
      "target": {
        "source": "example-agency"
      },
      "evidence": [
        {
          "url": "https://example.org/agency/licence",
          "readOn": "2026-11-02",
          "section": "Bulk access"
        }
      ]
    }
  ]
}
```

- `@context` is exactly the two entries shown, and `profile` is the profile's IRI.
- `permission` and `prohibition` are arrays of rules. A rule has one `action`, a `target`, optional `constraint`s, `evidence` and, on a permission only, `duty` entries.
- In every duration each component is at most nine digits and seconds take no fraction. A year counts as 365 days and a month as 30.

[`test/fixtures/rights/public-set.jsonld`](../test/fixtures/rights/public-set.jsonld) is a whole record for an openly licensed source, [`test/fixtures/rights/fee-set.jsonld`](../test/fixtures/rights/fee-set.jsonld) one for a source that charges for its predictions, and [`test/fixtures/rights/narrowed-set.jsonld`](../test/fixtures/rights/narrowed-set.jsonld) one whose rules narrow by station, deployment, observation period, date, purpose and territory. Between them, the fixtures and the sources' records use every term of the profile, and a test keeps it so.

## Actions

An action is one of ODRL's five or one of the profile's six. Each profile action is included in an ODRL action, so a permission for the broader action covers the narrower one: a `distribute` permission covers `publish`, and no permission for `publish` covers `distribute`.

| Action                 | Included in  | What it means in Stillwell                                                         |
| ---------------------- | ------------ | ---------------------------------------------------------------------------------- |
| `derive`               | none         | Compute a new product from the data.                                               |
| `display`              | none         | Show the data to a person.                                                         |
| `distribute`           | none         | Pass the data to others.                                                           |
| `reproduce`            | none         | Copy the data.                                                                     |
| `grantUse`             | none         | Let others use the data, on terms inside the provider's own.                       |
| `fit`                  | `derive`     | Fit harmonic constants to a station's levels.                                      |
| `publish`              | `distribute` | Put the data in the public archive.                                                |
| `deliverApi`           | `distribute` | Deliver the data through Stillwell's API, whether or not the caller is identified. |
| `bulkExport`           | `distribute` | Deliver the data as files in bulk.                                                 |
| `distributeDerivative` | `distribute` | Pass on a product computed from the data.                                          |
| `storeOffline`         | `reproduce`  | Keep a copy for use without a connection.                                          |

## Targets and dates

A `target` names a `source` and narrows it. A source ID follows the rules for source IDs in [`src/sources/ids.ts`](../src/sources/ids.ts): lower-case letters, digits and hyphens starting with a letter, and not a name the site or the store reserves, such as `reports`, `stations` or one starting with `docs`. Every narrowing is optional, and an absent one covers everything.

- `station` is a non-empty list of the source's own station IDs, each the `source_id` a station has in the archive without its `<source>/` prefix, and `deployment` a non-empty list of the source's deployment IDs. Both follow the repository's rule for a `source_id`: letters, digits, `_`, `.`, `~` and `-`, and not only dots. A station ID also names a folder in the archive, so it is not `recent`, does not start with a dot and does not end in `.parquet` or `.json`, as [`src/store/paths.ts`](../src/store/paths.ts) sets out. A target with `deployment` names exactly one station, since a deployment ID belongs to its station.
- `product` is a non-empty list, with no product repeated, drawn from `levels`, `extremes`, `predictions`, `fits`, `constituents` and `datums`. The last four are computed from observations rather than observed.
- `origin` is `supplied`, the provider's own product delivered as the provider supplies it, or `computed`, a product Stillwell computes from the provider's observations. Terms often treat the two differently: a provider may license its own predictions and say nothing of predictions computed from its levels. An absent `origin` covers both. `levels` and `extremes` are always observed, so a target whose `product` list holds only those cannot be `computed`.
- `observationPeriod` is `{ "from", "to" }`, which observations the rule covers. It needs at least one of the two; an empty period is refused.

When two permissions of a record for the same action, or for an action and the ODRL action that includes it, both match the same data, the narrowest governs, and the broader one does not apply to that data. A target is narrower than another when it covers only part of what the other covers: a rule that names stations is narrower than a source-wide one, and a rule that names deployments is narrower than one that names their station. So a record can state a source's general terms once and give the stations of another owner their own rule, with its own duties, without listing every other station. When neither target is narrower than the other, as with one rule narrowed by station and another by product, both apply and the holder owes the duties of both. A prohibition is not set aside this way: it applies to everything it matches.

A rule has two kinds of date, and they answer different questions. `observationPeriod` says which observations are covered. A `dateTime` constraint says when the use is authorized. Terms for 2000 to 2020 observations can authorize use only during 2026.

Every date is a full ISO 8601 UTC date ending in `Z`, and a period is half-open: `from` is included and `to` is not. A `from` that is not before its `to` is refused.

## Constraints

A constraint is `{ "leftOperand", "operator", "rightOperand" }`.

| Operand             | Operators                  | Right operand                                                                                                |
| ------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `dateTime`          | `gteq`, `gt`, `lt`, `lteq` | A date. At most one lower bound and one upper bound.                                                         |
| `purpose`           | `eq`, `isAnyOf`            | One of `commercial`, `research`, `education`, `personal`, `navigation`, or a list of them.                   |
| `spatial`           | `eq`, `isAnyOf`            | An assigned ISO 3166-1 alpha-2 country code such as `CA`, or a list of them. `UK` and `ZZ` are not assigned. |
| `predictionHorizon` | `lteq`                     | A positive ISO 8601 duration: how far past the time of a request a prediction may reach.                     |
| `stationCount`      | `lteq`                     | A positive whole number: the most stations one product or delivery may cover.                                |

A use has one purpose. A use for commercial advantage is `commercial` whatever its field, so a consultancy's research and a commercial vessel's navigation are `commercial`, and a licence that allows only non-commercial use is written as the other four.

A rule has at most one constraint on each operand other than `dateTime`. A `dateTime` constraint with `gt` or `lteq` is moved by a millisecond so the bound is exclusive or inclusive as written, and two bounds that leave no time authorized are refused. A rule with no constraint is authorized at any time, for any purpose, in any territory, for predictions of any reach and for any number of stations.

## Duties

A permission may carry duties, which are what the holder owes for the use.

- `attribute` and `notice` carry `text`, the credit or the notice to show, with at least one visible character. Either may carry `"requested": true` when the provider asks for it without making it a condition of use; without `requested` the duty is required. `requested` is only ever `true`, and belongs to these two duties alone. In a terms record, a credit is the provider's own line as its pages give it, without a label such as "Credit:" that the licence does not make part of the line, and without wording that refers to the provider's own page. Where an adapter's `attribution` differs from that line, the record keeps the provider's and the adapter is what changes. A record gives the same credit on every rule that passes the same material on.
- `report` is usage reporting to the provider.
- `delete` removes what was received, and may carry `within`, a positive ISO 8601 duration. `P0D` and `PT0S` are refused.
- `compensate` is ODRL's action: a fee or royalty is owed for the use. The amount and the way it is paid are never in the record, and the duty takes no `text` or `within`.
- `obtainConsent` is ODRL's action: the provider must authorise the use before it happens. It may carry `text` saying how to ask.
- `refresh` means the holder must fetch the data again within `within`, a required positive ISO 8601 duration, because the provider revises what it publishes.

`text` belongs to `attribute`, `notice` and `obtainConsent` only, `requested` to `attribute` and `notice` only, and is required on the first two. Wherever the profile asks for visible text, in a duty's `text` or a citation's `section`, the text holds at least one letter or number. A Hangul filler is not a letter for this purpose, and a mark, symbol, emoji, variation selector or zero-width character alone is not enough. `within` belongs to `delete` and `refresh` only, and is required on `refresh`. A rule carries each duty action at most once, except `notice`, which may appear once for each different text. A prohibition has no duties.

## Evidence

Every rule carries `evidence`, a non-empty list of what it rests on, in every kind of record. Each entry is exactly one of two kinds.

A public fact cites the published terms the rule was read from:

- `url`, the address of the terms: an absolute `https:` IRI exactly as written, with no whitespace, control or format character, lone surrogate, noncharacter, or any of `<`, `>`, `"`, `{`, `}`, `|`, `\`, `^` and the backtick;
- `readOn`, the `YYYY-MM-DD` date the terms were read there, which must be a real calendar date;
- `section`, optional, the clause or heading the rule comes from;
- `digest`, optional, `sha256:` followed by the 64 lower-case hex digits of the document as read, so a later reading can tell whether the text changed.

A private finding is `{ "private", "readOn" }` and nothing else; a `url`, `section` or `digest` beside `private` is refused. `private` is one of:

- `agreement`, the provider agreed it with Stillwell in writing;
- `correspondence`, the provider said it in reply to a question;
- `decision`, the maintainers' own reading of the best public information they have, made where the provider's pages do not settle a use and the provider has not answered; see [Three kinds of record](#three-kinds-of-record).

`readOn` is the date of the agreement, reply or decision. A private finding names no person, document or tracker.

Evidence says where a rule came from. It changes nothing about what the rule permits or prohibits.

## What validation refuses

`readTerms` reads a record from its JSON text. It decodes the text itself and refuses a key repeated in one object, naming the key and where it is; two spellings of a key that decode the same, such as one with an escape, are the same key, and text inside a string value is not a key. It then hands the decoded record to `parseTerms`, and like `parseTerms` it never throws.

`parseTerms` collects errors across the whole record and returns them together. Within one entry, an error that leaves the rest of the entry unreadable, such as an unknown operand, ends the checks on that entry; an unknown operand and an unknown operator are both reported, and so are an unknown duty and its text with nothing visible in it. It never throws, whatever it is given. It refuses:

- an unknown key at any level, and an unknown action, operand, operator, product, origin, purpose or duty;
- a `@context` or `profile` other than the profile's own, an `Agreement`, which is not in this profile, any other `@type` but `Set`, and a `uid` outside the record id grammar or its three namespaces;
- a published terms or finding record whose `assigner` is not a provider party, a decision record whose `assigner` is not Stillwell, a record with no permission and no prohibition, and one whose rules name more than one source;
- a rule whose evidence does not fit its record's kind as the table above sets out, and an `assignee` or `assigner` on a rule;
- a hole in any array, read as a missing entry;
- a `delete` duty whose `within` is not a positive duration, a `refresh` duty without one, a `predictionHorizon` that is not a positive duration, a `stationCount` that is not a positive whole number, a duration component of more than nine digits or with a fraction, and an `observationPeriod` with neither `from` nor `to`;
- a territory that is not an assigned ISO 3166-1 alpha-2 code;
- an empty `station`, `deployment` or `product` list, a station or deployment ID that breaks the `source_id` rule, a station ID that cannot name a station folder, a value repeated in any list, a duty action repeated in one rule except `notice` with different text, two public facts in one rule with the same `url` and `section`, two private findings in one rule of the same kind and date, a `deployment` without a `station` list of exactly one station, a source ID that `src/sources/ids.ts` refuses, a date that is not a full UTC date or not a real instant, and a `computed` origin on a target of observed products only;
- a second constraint on any operand but `dateTime`, a second lower or upper `dateTime` bound, and an operator the operand does not allow;
- a duty on a prohibition, a `text` or `within` on a duty that does not take it, an `attribute` or `notice` duty without visible `text`, and an `obtainConsent` duty whose `text` has none;
- a rule without `evidence`, empty `evidence`, a private finding of an unknown kind or with any key but `private` and `readOn`, a public fact whose `url` is not an absolute `https:` IRI as written above, whose `readOn` is not a real `YYYY-MM-DD` date, whose `section` is blank or whose `digest` is not a sha256 digest;

## The two licence fields

An adapter states two fields about its source's licence, `redistribution` and `commercial_use` (`SourceMetadata` in [`src/schema.ts`](../src/schema.ts)). `deriveLicense` in [`derive.ts`](../src/rights/derive.ts) reads two fields of the same names from a source's records, at a time, for the source's default or for one station:

- `redistribution` is true where anyone may `publish` the source's levels for at least one purpose, so a non-commercial licence leaves it true.
- `commercial_use` is true where anyone may both `publish` them and `deliverApi` them for the `commercial` purpose.

It reads the permissions for the action asked about, or the ODRL action that includes it, that reach the levels the provider supplies: at the station asked about, or source-wide for the default. A rule that names stations is an exception to the default and never part of it.

- Among the permissions that cover all of those levels, the narrowest govern, as [Targets and dates](#targets-and-dates) says, and a permission for `publish` is narrower than one for `distribute`. A narrower permission governs for every purpose, whether it names it or not, so it states all the terms of what it names. One that has lapsed still governs what it names, and allows nothing. One whose authorized span has not started is left out.
- Permissions for the same action and target are alternatives, as where one purpose is free and another owes a fee, and their purposes add up.
- Permissions that differ and are not narrower than one another all apply, and so does one that covers only some deployments or observations of those levels. Only a purpose each of them allows is left.
- A permission allows nothing while it is not authorized, where it is limited to some territories or a number of stations, and where it owes `compensate`, `obtainConsent` or `delete`: none of those lets anyone keep the levels in a public archive.
- A prohibition in force, in a terms or a decision record, removes its purposes, or every purpose where it names none.

Each field comes with its basis. It is `terms` where the provider's terms records alone make the field true, `decision` where it takes Stillwell's decision records beside them, and `none` where the field is false. A decision permission adds only a purpose the terms leave open: one that no terms permission reaching the same levels names. Where a terms permission names a purpose, it settles that purpose, lapsed, limited or owing a fee though it be, and a permission with no `purpose` constraint names them all. One whose authorized span has not started settles nothing until it starts. A decision permission is not read where a terms permission names fewer of the levels than it does, such as one station of a source-wide decision or some deployments or observations of the levels asked about, and no decision lifts a prohibition. A finding record is never read.

The derived `redistribution` can be false where the adapter's is true. A source whose terms ask for permission to republish is in the public store once permission is asked for, and derives as false until a record shows it given.

[`test/rights-derive.test.ts`](../test/rights-derive.test.ts) derives both fields for every source that has a record, on the day it runs, and fails where either differs from the adapter's `license`. It does the same for every station the records name, against the source's default or, for a station the adapter sets apart, the `commercial_use` listed in the test's `STATION_OWN` table beside where the adapter sets it. A field known to differ is listed in the `DIFFERS` table, which gives no reason, and the test also fails on a listed field that no longer differs. A source without a record is not checked, and the test's `RECORDED` and `DECIDED` lists name the sources that have a terms record and a decision record, so a source that loses a record fails there. Nothing reads the derived fields in place of the adapter's.

## What this layer does not do

A record describes what a provider permits and nothing else. Grants from Stillwell to its own recipients, and deciding whether a given request may be served, are separate work. Nothing here changes what Stillwell serves.
