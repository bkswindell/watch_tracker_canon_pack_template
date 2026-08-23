# Contributing to the Canon Pack Template

This repository defines reusable Canon Pack authoring and release mechanics. Contributions should improve the general standard rather than introduce one franchise's data.

## Before opening a change

1. Search existing issues and pull requests.
2. Open a proposal before changing the Canon Pack interface, identity rules, provenance model, or release artifact.
3. Keep changes deterministic, franchise-independent, and reviewable.
4. Add valid and invalid fake examples when executable schema behavior changes.
5. Do not include real franchise artwork, copied prose, scraped data, credentials, private data, or third-party material without documented redistribution rights.

## Developer Certificate of Origin

Every commit must be signed off under the [Developer Certificate of Origin 1.1](DCO.md):

```bash
git commit -s -m "type: concise description"
```

The sign-off certifies that you have the right to submit the contribution under the repository license.

## Pull requests

Describe:

- the contributor or Pack-author problem;
- the interface and compatibility impact;
- the validation performed and actual results;
- whether existing Pack repositories would need an explicit upgrade;
- all third-party sources and licenses; and
- any unresolved design or legal assumption.

Generated output must be reproducible from reviewed source. Generated reports support review but do not approve themselves.

## Downstream Packs

Creating a Pack from this Template does not transfer Pack ownership to Watch Tracker and does not make the Pack an official or endorsed project. A Pack owner must replace fake metadata, select a Pack license, publish contacts and policies, and accept responsibility for the Pack's contents and contributors.
