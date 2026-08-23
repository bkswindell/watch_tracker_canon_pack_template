# Canon Pack Contract 0.1

## TL;DR

Contract `0.1.0` is the smallest executable Pack contract needed for the Watch Tracker MVP import seam. Authors edit YAML records under `src/`. The validator applies closed JSON Schema and cross-record rules. The compiler emits deterministic canonical JSON plus an independently verifiable inventory and SHA-256 checksum set. The contract does not certify rights, canon, truth, or legal reuse.

## Compatibility and stability

- Authoring contract: `0.1.0`.
- Release contract: `0.1.0`.
- Pack version: independent semantic version declared by the Pack Owner.
- Core compatibility: Pack-declared range in `pack.compatibility.coreSchema`.

Contract `0.1.0` is intentionally narrow and pre-production. An incompatible authoring or artifact change requires a new contract version; silently changing existing contract semantics is prohibited.

## Authoring root

A Pack root contains:

```text
canon-pack.config.yaml
src/
├── pack.yaml
├── sources/*.yaml
├── containers/*.yaml
├── watchables/*.yaml
├── memberships/*.yaml
└── relationships/*.yaml
```

`canon-pack.config.yaml` must contain only:

```yaml
contractVersion: 0.1.0
sourceDirectory: src
```

Every collection entry is one regular `.yaml` file. Symlinks, special files, nested directories, unsupported extensions, unknown `src/` entries, and duplicate YAML keys are rejected.

## Record surface

### Pack

`src/pack.yaml` declares the immutable Pack UUIDv7, mutable slug/title, scope, SemVer Pack version, Pack Owner, maintainers, Pack license, repository, security and copyright contacts, governance/takedown/provenance-policy URLs, source policy, explicit independent-maintenance and non-endorsement status, and the bounded Core schema compatibility range. The Pack Owner controls and is responsible for the Pack; using this Template does not transfer ownership or imply Watch Tracker endorsement.

### Sources

Each source record declares an immutable ID, slug, title, source type, citation, URL, retrieval date, and source license. Contract `0.1.0` supports `fictional-primary`, `official`, `open-dataset`, and `reference` source types.

A source entry documents evidence and reuse context. It does not prove a submitted claim is accurate or legally reusable.

### Containers

Containers are `series` or `season` records with immutable IDs, mutable slugs/titles, and provenance. Containers organize Watchables through membership records; they do not own embedded Watchable arrays.

### Watchables

Watchables are `movie`, `episode`, `special`, or `short` records. Each declares:

- immutable ID;
- mutable slug and title;
- original short summary;
- positive runtime in minutes;
- exactly one Phase 1 First Public Release fact;
- record provenance; and
- optional typed external identifiers with provenance.

The First Public Release fact uses an exact `YYYY-MM-DD` day, `announced` or `released` status, and supporting provenance. Later corrections replace the Pack release; user viewing history does not determine release facts.

### Memberships

Memberships are first-class records linking a Watchable or Season to a Series/Season container. Roles are:

- `primary-series`;
- `primary-season`; and
- `secondary-series`.

Primary roles may appear at most once per member. `primary-season` targets a Season; series roles target a Series. `position` is a positive author-declared ordering hint, not record identity.

### Relationships

Relationships are first-class directed edges from `prerequisiteId` to `watchableId`. Types are:

- `required`;
- `recommended`;
- `sequence`; and
- `optional-connection`.

Both endpoints must be existing Watchables. Self-relationships and duplicate logical edges are rejected. The combined `required` and `sequence` graph must be acyclic. Recommended and optional connections do not create hard dependency cycles.

## Identity rules

All durable IDs use lowercase UUIDv7. IDs are globally unique within a Pack across the Pack, sources, containers, Watchables, memberships, and relationships. Source slugs are unique among sources. Entity slugs are unique across containers and Watchables but remain mutable aliases.

The compiler generates:

```text
urn:watch-tracker:canon-pack:<pack-uuid>:entity:<entity-uuid>
```

for every compiled container and Watchable. Authors never derive or edit this URN.

## Provenance rules

Governed claims reference source IDs using one of:

- `quoted`;
- `summarized`;
- `inferred`;
- `calculated`; or
- `contributor-defined`.

Every referenced source must exist. `inferred` claims require a non-empty explanatory note. Record-level provenance supports descriptive claims; consequential release facts, external identifiers, memberships, and relationships carry their own provenance.

## Validation

```bash
npm ci
npm run validate
npm test
npm run typecheck
```

Validation rejects, at minimum:

- schema violations and unknown fields;
- malformed UUIDv7 identities, slugs, SemVer Pack versions, or bounded Core compatibility ranges;
- duplicate IDs, source/entity slugs, or external identifiers;
- unknown provenance sources;
- invalid membership references or role/container combinations;
- missing relationship endpoints, self-edges, duplicate edges, and required/sequence cycles;
- unsafe authoring entries; and
- invalid release controls, record/control ordering, fixed file sets, or artifact bytes.

Technical validation confirms contract conformance only. It does not certify canon, factual accuracy, originality, copyright ownership, trademark rights, privacy compliance, or permission to redistribute.

## Deterministic compilation

```bash
npm run build
npm run verify-release -- dist/lantern-vale-0.1.0
```

Compilation sorts records by immutable ID, recursively sorts JSON object keys, preserves meaningful array order, uses two-space JSON indentation, emits UTF-8/LF bytes, ends every file with one newline, and emits no clock time, host path, random value, or environment-specific metadata. Two independent builds from the same source produce byte-identical files.

Builds atomically reserve the final destination directory before writing and never rename over or replace an existing destination. If construction fails after reservation, the incomplete destination remains fail-closed and must be removed deliberately before retrying; it cannot pass release verification. This prevents stale generated files from being silently mixed with a new release.

## Release artifact

```text
<pack-slug>-<pack-version>/
├── manifest.json
├── compatibility.json
├── inventory.json
├── checksums.json
└── data/
    ├── pack.json
    ├── sources.json
    ├── containers.json
    ├── watchables.json
    ├── memberships.json
    └── relationships.json
```

Only these regular files and the `data/` directory are permitted in contract `0.1.0`. No Pack code is executed.

### Acyclic checksums

The control graph deliberately avoids circular digests:

1. `inventory.json` lists `manifest.json`, `compatibility.json`, and every `data/*.json` payload with media type and byte count. It lists neither itself nor `checksums.json`.
2. `checksums.json` contains SHA-256 digests for `inventory.json` and every inventoried file.
3. `checksums.json` never hashes itself.

The independent verifier requires:

```text
inventory paths = checksum paths minus inventory.json
actual files    = checksum paths plus checksums.json
```

It also rejects unsafe paths, symlinks, special files, unexpected directories, missing/unlisted files, noncanonical JSON, unsorted record/control arrays, invalid control schemas, byte-count mismatches, and SHA-256 mismatches. Loader, builder, and verifier operations retain no-follow directory descriptors and access accepted files through descriptor-backed paths, preventing a validated pathname from being redirected by later symlink or directory replacement. The verifier opens each fixed artifact file once and reuses that exact in-memory byte snapshot for canonical parsing, schema checks, byte counts, checksums, and payload semantics; importers must consume the verified snapshot rather than reopen artifact paths.

## Fake Pack

The root source describes **Lantern Vale Stories**, an invented Apache-2.0 Pack. It includes every 0.1 Watchable and relationship type without real franchise data. The generated artifact at `examples/lantern-vale-0.1.0/` is suitable for the first Core importer integration test.
