# GitHub Free Branch Controls

## Current Decision

KitchenIQ remains a private GitHub Free repository. GitHub does not provide remote branch-protection rules or rulesets for this plan and repository visibility. Consequently, GitHub cannot technically block a direct push, a force push, or a merge with failing CI.

The project uses the controls below instead. This is an explicit operating decision, not an assumption that GitHub is enforcing the policy.

## Required Controls

1. Every local clone enables the tracked pre-commit hook by running `./scripts/setup-git-hooks.sh`.
2. The hook rejects all direct local commits outside `feature/*`.
3. The assistant obtains explicit project-owner approval before every commit.
4. Work is proposed through pull requests: `feature/*` to `release/*`, then `release/*` to `main`.
5. The project owner manually confirms that GitHub Actions shows successful `Branch policy` and `Quality` checks before merging any pull request.
6. No one force-pushes or directly pushes to `main` or a `release/*` branch.

## Limits

Local hooks can be bypassed by a person with repository access, and GitHub Free will still accept direct pushes to this private repository. This project relies on the owner and contributors following the documented workflow until branch protection becomes available.

## Future Upgrade Path

If the repository is made public or the account moves to GitHub Pro or higher, configure remote branch protections as follows:

- `main`: require pull request, `Branch policy`, `Quality`, up-to-date branch, resolved conversations, linear history; disallow force pushes and deletion.
- `release/**`: require pull request, `Branch policy`, `Quality`, and disallow force pushes and deletion.

After enabling remote protection, retain the local hook as a fast feedback mechanism.
