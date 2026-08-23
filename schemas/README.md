# Schemas

## TL;DR

Contract `0.2.0` has two closed JSON Schema surfaces. It adds declarative Watchable Types and replaces each Watchable's fixed `kind` with a `watchableTypeId` reference:

- `authoring/canon-pack.schema.json` validates the aggregated editable YAML record model.
- `release/control-files.schema.json` validates the manifest, compatibility, inventory, and checksum control objects.

Schemas define machine-checkable structure. [Canon Pack contract 0.2](../docs/canon-pack-contract-0.2.md) defines cross-record semantics, deterministic byte rules, evidence expectations, and review boundaries that JSON Schema cannot express alone.

Schema success is technical contract validation, not legal certification or factual approval.
