# Dependency security triage

Checked October 26, 2026 against npm advisories and the installed dependency tree. This is an open release gate, not a claim that every vulnerable path is exploitable or that the app is cleared for release.

## Applied patches

Two exact npm overrides retain Expo SDK 57 and avoid changing direct native package versions:

| Dependency | Before → after | Evidence |
| --- | --- | --- |
| `shell-quote` | 1.10.0 → 1.11.0 | Critical quoting injection advisory, transitive through React Native developer tools. [Advisory](https://github.com/advisories/GHSA-pqg4-j6r4-53mv) |
| `source-map-js` | 1.2.1 → 1.2.2 | High denial-of-service advisory, transitive through Metro/PostCSS. [Advisory](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) |

Installed with `npx expo install` after updating `package.json` overrides. The two overrides first reduced the audit from 14 findings (including one critical) to 12. Expo’s online compatibility check then identified supported SDK 57 patches; applying `npx expo install --fix` upgraded Expo to 57.0.31, Router to 57.0.29 and related SDK packages. The latest audit reports nine findings (six high, three moderate). npm counts affected parent packages as well as root advisory packages; these numbers are not twelve independent vulnerabilities. The lockfile pins the patched transitive versions. Remove overrides only after upstream ranges resolve to patched versions and a clean install is verified.

## Remaining compatibility work

- **node-forge 1.4.0:** RSA signature verification advisory affects the latest version returned by the registry during this check. Used by Expo CLI/code-signing tooling. No patched 1.4.1 package was available. Track upstream and verify the affected signing path before release; do not claim safety merely because this is tooling. [Advisory](https://github.com/advisories/GHSA-86w9-cpqp-85rv).
- **Zod 3.25.76:** the advisory marks versions below 4.6.6. Expo CLI and ESLint dependencies currently require the v3 API. The registry lists 4.6.7, but forcing a major-version override could break their validation behavior. Resolve through a compatible upstream release or an audited patch, then test the affected tooling. [Advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).
- **decode-uri-component 0.2.2:** used by query-string 7.1.3 in Expo Router. Registry latest 0.5.1 is ESM, while the existing consumer uses CommonJS; do not assume a global override is API-compatible. This is a routing/runtime concern requiring particular attention to malformed links. [Advisory](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr).
- **uuid through xcode/config-plugins:** the supported Expo patches removed this vulnerable dependency path from the installed tree; it no longer appears in the current audit. [Original advisory](https://github.com/advisories/GHSA-w5hq-g745-h8pq).
- **React test-renderer peer mismatch:** test-renderer 1.3.0 brings react-reconciler 0.34.0 requesting React ^19.3, while Expo SDK 57 currently installs React 19.2.3. Current tests pass, but this warning remains unresolved. Do not upgrade React alone outside Expo's supported matrix.

`npm audit fix --force` suggested changes including Expo 44 and Router 58. Those are not safe automatic fixes for this SDK 57 app. They were not applied. A future SDK migration must read the matching Expo version documentation, update the coordinated dependency set, regenerate a native build, and rerun device validation.

## Repeatable verification

Run `npm audit --json`, inspect root `via` advisories and `npm ls <affected-package> --all`, then verify candidate release metadata. After targeted changes, run `npm run check`, Expo dependency validation, and the iOS production export. A signed iPhone build remains a separate gate. Run a fresh audit again at release time; a passing app test suite does not negate an advisory.
