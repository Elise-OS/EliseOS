# Contributing to Élise OS

Thank you for helping build respectful, local-first technology for families and caregivers.

## Principles

- Never introduce a camera, microphone, remote dependency, or secondary use of personal data without an accepted architecture decision record.
- Never present an estimate as certainty. A degraded sensor state must be visible to the family.
- Keep Home Assistant as the home automation engine and Élise Core as the sole business decision authority.
- Keep pull requests focused and use Conventional Commits.

## Workflow

1. Open or reference an issue describing the user outcome.
2. Add an ADR under `docs/adr` before a structural, privacy, security, or compatibility change.
3. Run `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.
4. For Home Assistant bridge changes, test the pinned release and the previous monthly release.

## License and contributor agreement

Élise OS is published under the [Élise OS License 1.0](LICENSE): the source code is public, use is free of charge for families, and [professional use](COMMERCIAL.md) requires an agreement. This is not an open source license. You keep the ownership of your work.

Before a first contribution is merged, its author accepts the [contributor license agreement](CLA.md) by ticking the box in the pull request. Maintainers do not merge an external contribution without it.

The name and logo of Élise OS follow [TRADEMARK.md](TRADEMARK.md).
