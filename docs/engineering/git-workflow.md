# Git Workflow

## Purpose

This repository uses a release-branch workflow. `main` represents production-ready code and is the only branch used for deployment. Work is developed on feature branches and introduced to production through a versioned release branch.

## Branches

| Branch pattern | Created from | Purpose | Direct commits |
| --- | --- | --- |
| `main` | — | Production and deployment source | Never |
| `feature/<short-description>` | `main` | One focused unit of development | Allowed only after project-owner approval |
| `release/vX.Y.Z` | `main` | A release candidate that receives approved feature pull requests | Never |

Examples: `feature/project-foundation`, `feature/pantry-manual-entry`, and `release/v0.1.0`.

## Normal Release Flow

1. Start from an up-to-date `main` branch and create a `feature/<short-description>` branch.
2. Implement the change and its tests. Run the local quality checks.
3. Ask the project owner to approve the exact commit scope. Do not commit before approval.
4. Commit only on the feature branch and push it.
5. When a release is ready, create `release/vX.Y.Z` from `main`.
6. Open a pull request from the feature branch into the release branch. CI must pass.
7. Test the complete release candidate. Fixes are made on new feature branches and merged into the release branch through pull requests.
8. Open a pull request from `release/vX.Y.Z` into `main`. CI must pass before merge.
9. Tag the merge on `main` as `vX.Y.Z` and deploy from `main`.

## Enforcement

- GitHub Actions validates pull-request direction: `feature/*` to `release/*`, then `release/*` to `main`.
- The repository is private on GitHub Free, where GitHub does not provide remote branch protection. GitHub CI is a visible quality signal, not a server-enforced merge gate.
- Before opening or merging a pull request, the project owner manually verifies that the `Branch policy` and `Quality` checks pass.
- GitHub cannot enforce a human's approval of an AI-generated commit. That is a project operating rule: the assistant must obtain explicit approval before every commit.

## Local Commit Guard

A local Git hook runs whenever someone tries to commit.

- Commits are allowed only on branches named `feature/*`.
- A commit on `main` or `release/*` is rejected.
- The hook is active on this computer now.
- Future clones can activate it with:

  ```bash
  ./scripts/setup-git-hooks.sh
  ```

Every contributor must enable the versioned local hook after cloning the repository.

## Local Commands

```bash
git switch main
git pull --ff-only
git switch -c feature/short-description

# After project-owner approval
git add <specific-files>
git commit -m "feat: describe the change"
```

Never use direct pushes or commits to `main`. Never force-push a release branch.

## New Clone Verification

After enabling the hook, verify it with:

```bash
git config --get core.hooksPath
```

The result must be `.githooks`.
