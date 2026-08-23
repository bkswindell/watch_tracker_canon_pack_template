# Repository Structure

## Foundation-stage layout

```text
.
├── README.md
├── CONTRIBUTING.md
├── GOVERNANCE.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
├── COPYRIGHT_POLICY.md
├── DCO.md
├── LICENSE
├── docs/
│   ├── pack-ownership-and-licensing.md
│   └── repository-structure.md
├── schemas/
│   └── README.md
├── src/
│   └── README.md
├── examples/
│   └── README.md
└── .github/
    ├── PULL_REQUEST_TEMPLATE.md
    └── ISSUE_TEMPLATE/
```

The foundation does not create speculative schema, source, or build files. Each location explains its intended responsibility until contract `0.1` introduces executable content.

## Planned contract-stage additions

The next milestone may add only what the fake vertical slice exercises:

```text
canon-pack.config.yaml
package.json
schemas/authoring/
schemas/release/
src/pack.yaml
src/sources/
src/watchables/
src/containers/
src/relationships/
examples/minimal-valid/
fixtures/invalid/
scripts/
```

Generated `dist/` and `reports/` content should not become hand-authored source. Exact commands and ignore rules will be introduced with the executable tooling rather than documented as if they already exist.

## Source and release separation

Editable source may use review-friendly YAML, comments, citations, and decision records. Tracker instances consume normalized JSON release artifacts with manifests, compatibility metadata, file inventories, and checksums. The compiler owns that seam so contributors and consumers do not duplicate normalization logic.
