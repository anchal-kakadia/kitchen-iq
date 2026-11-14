# Contributing to KitchenIQ

## Before You Start

Use the pinned Node version and enable the repository hook:

```bash
fnm use
npm ci
./scripts/setup-git-hooks.sh
```

The hook rejects direct local commits outside `feature/*` branches.

## Branches and Commits

- Create a focused `feature/<short-description>` branch from `main`.
- Implement the change with relevant tests.
- Run `npm run check`.
- Get explicit project-owner approval before committing.
- Commit only on the approved feature branch.
- Open pull requests in this order: `feature/*` to `release/vX.Y.Z`, then `release/vX.Y.Z` to `main`.

The full policy, including GitHub Free limitations, is documented in [docs/engineering/git-workflow.md](docs/engineering/git-workflow.md).

## Pull Requests

Use the pull-request template. Before a merge, the project owner confirms that the `Branch policy` and `Quality` GitHub Actions checks have passed.
