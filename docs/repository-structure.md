# Repository Structure

## TL;DR

The repository is both a reusable template and a valid fake Canon Pack. Editable Pack YAML, reusable contract tooling, tests, schemas, and one generated example artifact are intentionally separate.

```text
.
├── canon-pack.config.yaml
├── src/                         Editable fake Pack YAML
│   ├── pack.yaml
│   ├── sources/
│   ├── containers/
│   ├── watchable-types/
│   ├── watchables/
│   ├── memberships/
│   └── relationships/
├── schemas/
│   ├── authoring/
│   └── release/
├── tooling/                     Reusable library modules
├── scripts/                     Thin CLI adapters
├── tests/
│   └── fixtures/invalid/        Invalid overlay records
├── examples/
│   ├── lantern-vale-0.1.0/      Immutable historical artifact
│   ├── lantern-vale-0.2.0/      Immutable historical artifact
│   └── lantern-vale-0.2.1/      Current generated importable artifact
├── docs/
│   └── erd/                     Generic DrawDB conceptual model
├── package.json
├── package-lock.json
└── tsconfig.json
```

## Boundaries

- `src/` is reviewed authoring source. A production Tracker never imports it.
- `schemas/` defines closed machine-readable syntax for contract `0.2.0`.
- `tooling/` owns loading, semantic validation, canonicalization, compilation, and independent verification.
- `scripts/` only translate CLI arguments and exit status into tooling calls.
- `tests/fixtures/invalid/` contains focused overlays applied to temporary copies of the fake Pack; it does not duplicate the complete source tree.
- `examples/lantern-vale-0.2.1/` is generated deterministic release evidence; the `0.1.0` and `0.2.0` artifacts remain unchanged for history.
- `docs/erd/` contains the editable Generic DrawDB conceptual ERD and a validated DBML fallback; it documents the contract but does not define a Core physical database schema.
- `dist/`, `node_modules/`, coverage, and logs are ignored and never hand-authored.

See [Canon Pack contract 0.2](canon-pack-contract-0.2.md) for current record and artifact semantics and
[Canon Pack 0.1 ERD](erd/README.md) for the logical relationship view.
