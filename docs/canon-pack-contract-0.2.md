# Canon Pack Contract 0.2 — Declarative Watchable Types

## Scope

Contract `0.2.0` replaces the fixed Watchable `kind` enum with Pack-owned Watchable Type records. Series and Season remain structural Container kinds and are not Watchable Types.

This is the first bounded M2 contract slice. Later M2 slices may add other accepted normalized Canon structures before the Template is tagged or released.

## Authoring model

Each Pack declares `src/watchable-types/*.yaml` records with:

- immutable UUIDv7 `id`;
- unique slug-like `code`;
- non-empty `label`;
- non-negative integer `displayWeight`;
- source-backed `provenance`.

Every Pack must declare exactly one Type with each built-in code: `movie`, `episode`, `special`, and `short`. Additional codes are allowed. Lantern Vale declares `lantern-signal` and assigns **The Echo Line** to it, proving that Core does not require code changes for a custom Type.

Each Watchable now has a required `watchableTypeId`. The referenced Type must exist in the same Pack. Membership and relationship behavior depends on entity class, not Type code.

## Release model

The compiler emits ID-sorted `data/watchable-types.json`. Each Type receives the same generated canonical entity URN used by Containers and Watchables. Inventory and checksums cover the new file, and independent verification reconstructs and semantically validates the complete authoring document.

## Migration from 0.1.0

1. Set `canon-pack.config.yaml` contract version to `0.2.0`.
2. Add the four required built-in Type records with stable UUIDv7 identities.
3. Add any Pack-specific Types as ordinary records; do not encode their meaning in Core.
4. Replace every Watchable `kind` with the corresponding `watchableTypeId`.
5. Increment the Pack version and update its compatible Core schema range.
6. Rebuild and independently verify the release. The resulting fixed file set includes `data/watchable-types.json`.

Contract `0.1.0` source artifacts are not accepted by the `0.2.0` loader. Historical compiled artifacts remain immutable and are retained for auditability.
