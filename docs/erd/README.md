# Canon Pack ERD projections

## Current projection: Canon Pack 0.2

[`canon-pack-0.2.dbml`](canon-pack-0.2.dbml) is the current portable logical ERD
for the executable authoring contract `0.2.0` and normalized release artifacts
such as `0.2.1`. Import it with DrawDB's **File → Import from → DBML** command.
It documents the Pack, Source, Container, Watchable Type, Watchable, Membership,
and Relationship records, plus the normalized provenance associations.

This is a logical documentation projection, not an authored JSON/YAML surface
or a physical Core database schema. In particular, `ENTITY` is an ERD
supertype for Container and Watchable endpoint/member semantics, and
`logical_key` on `EXTERNAL_IDENTIFIER` is projection-only. The executable
contract remains authoritative for field names, allowed values, and validation.
See [Canon Pack contract 0.2](../canon-pack-contract-0.2.md) and
[schemas](../../schemas/README.md).

### 0.2 semantic rules represented by the projection

- Pack, Source, Container, Watchable Type, Watchable, Membership, and Relationship durable IDs are immutable lowercase UUIDv7 values. The compiler derives each record's canonical URN; titles, slugs, array positions, Type codes, and external provider identifiers are not identity.
- Source, Container, Watchable Type, Watchable, Membership, and Relationship records belong to one Pack. Source slugs and entity slugs are unique in their respective Pack namespaces.
- Every Watchable references exactly one Watchable Type in the same Pack via `watchableTypeId`. The four built-in Type codes (`movie`, `episode`, `special`, `short`) are required; Pack-specific codes are allowed. Series and Season remain Container kinds, not Watchable Types.
- A Watchable has exactly one first-public-release fact and may have zero or more external identifiers. Membership connects a Watchable or Season to a Series or Season; role and container kind constrain valid cardinalities. Relationship endpoints are distinct Watchables.
- Every provenance array is projected as one or more rows linking the owning record to a Source, with a provenance method and optional note. Inferred claims require a note, and every source reference resolves within the same Pack.
- Required and sequence Relationships form an acyclic directed graph; `recommended` and `optional-connection` edges are also directed Watchable-to-Watchable records.

The projection intentionally does not claim that all Generic foreign keys enforce
these cross-record, endpoint-class, cardinality, or graph rules.

## Historical projection: Canon Pack 0.1

The files below are retained historical artifacts for the executable contract
`0.1.0`; they are not the current ERD and are not updated for Contract 0.2.

[`canon-pack-0.1.drawdb.json`](canon-pack-0.1.drawdb.json) is the canonical
editable DrawDB diagram for `0.1.0`. Open a new **Generic** diagram in DrawDB,
choose **File → Import from → JSON**, and select the JSON file.
[`canon-pack-0.1.ddb`](canon-pack-0.1.ddb) is a byte-identical compatibility
copy for clients that expect the `.ddb` extension. JSON is preferred because
current DrawDB exports native JSON and applies the stricter diagram validator
to `.json` imports. [`canon-pack-0.1.dbml`](canon-pack-0.1.dbml) is its validated
portable fallback.

## Purpose

The diagram is a conceptual/logical ERD for communicating the current YAML/JSON contract as entities, identifiers, references, and cardinalities. It is not the final PostgreSQL physical schema for Watch Tracker Core.

It shows:

- Pack governance and repeatable maintainers;
- Sources and explicit provenance associations;
- an `ENTITY` supertype with `CONTAINER` and `WATCHABLE` roles;
- the one-per-Watchable First Public Release fact;
- optional external identifiers;
- first-class Membership records; and
- typed directed Relationship records.

## Import into DrawDB

1. Open [DrawDB](https://www.drawdb.app/editor).
2. Create or open a **Generic** diagram.
3. Select **File → Import from → JSON**.
4. Select `canon-pack-0.1.drawdb.json`.
5. Confirm the import.

DrawDB requires the open diagram and imported diagram to use the same database
mode. The canonical JSON declares `database: generic`.

Alternatively, choose **File → Import from → DBML** and select `canon-pack-0.1.dbml`.

## Logical projections

Contract `0.1.0` is authored as YAML collections and nested objects rather than SQL tables. The ERD therefore uses several explicit logical projections for readability:

- `pack_id` columns communicate aggregate containment;
- `ENTITY` provides one target for references shared by Containers and Watchables;
- provenance arrays become explicit association tables; and
- `EXTERNAL_IDENTIFIER.logical_key` represents an ERD-only compound row identity.

These projections are not additional authored `0.1.0` fields and do not prescribe future physical normalization.

## Semantic rules beyond Generic foreign keys

- Durable authored identifiers are immutable lowercase UUIDv7 values.
- Entity slugs are mutable and unique within the Pack entity namespace.
- Source slugs are independently unique within the Pack source namespace.
- Container kinds are `series` and `season`.
- Watchable kinds are `movie`, `episode`, `special`, and `short`.
- A Membership member may be a Watchable or Season, never a Series.
- Membership roles constrain the valid container kind.
- Relationship endpoints must both be Watchables and cannot be equal.
- The combined `required` and `sequence` relationship graph must be acyclic.
- Every provenance reference must identify a Source in the same Pack.
- A Watchable has exactly one Phase 1 First Public Release fact.

## Future Core boundary

The ERD deliberately excludes future Core database concepts such as imported releases, users, authentication, viewing sessions, Watch Focuses, local overrides, reconciliation, and setup state. Production Core imports must consume validated immutable Canon Pack release artifacts, and mutable user data must remain separate from imported Pack records.

## Validation

The committed artifacts were checked against DrawDB upstream commit
`bb3fdf0a0b088e1508129bfc5eb508e6dfa5bb01`. DrawDB does not publish a native
JSON format-version field, so this source revision is the compatibility pin.

- DrawDB JSON importer schema: pass;
- every relationship includes the runtime `fields` pair and the legacy
  `startFieldId` / `endFieldId` pair required by the current importer;
- all field types belong to DrawDB's uppercase Generic datatype set;
- the DDB compatibility copy imports and contains the complete diagram;
- JSON and DDB artifacts are byte-identical;
- relationship table and field targets: pass;
- Generic database mode: pass; and
- DrawDB DBML parser: pass.

The DrawDB model contains 15 logical tables, 23 relationships, three subject areas, and three explanatory notes.
