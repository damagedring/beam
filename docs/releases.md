# Beam Pages releases

The [Pages link](https://damagedring.github.io/beam/) serves the latest public build. Earlier entries record what was published at that address; they do not have separate live URLs. Dates are the original deployment dates in Korea Standard Time, not the dates when release labels were assigned.

The final 0.14 build uses the title **Beam 0.14** and the packaged version **0.14.0**. The table records verified Pages deployments.

| Release | Deployed source | Changes | Pages date (KST) |
| --- | --- | --- | --- |
| 0.13 | [d189faf](https://github.com/damagedring/beam/tree/d189fafed508a6e5cc670663be012fff50aac515) | Original 0.13 release | 2026-11-27 |
| 0.13 (maintenance) | [5d9b9a0](https://github.com/damagedring/beam/tree/5d9b9a00ebea4d1175a0242ce2f1f31d211b1ffd) | Subsequent 0.13 maintenance build | 2026-11-30 |
| 0.14a | [29bf857](https://github.com/damagedring/beam/tree/29bf8576aa308de5a083fdca780dfe57a0554aec) | Branding and inspection PDF update, originally labeled 0.13 | 2026-12-01 |
| 0.14b | [f078b9a](https://github.com/damagedring/beam/tree/f078b9a6a6cae82eeb4ce15558dd68049a24ea7e) | Unscanned barcode labels in product-name order | 2026-12-02 |

### 0.15a release candidate

Package version: **0.15.0**; built title: **Beam 0.15a**. Adds ASN-free Returns inspection and local work folders, includes shared inspection presentation and preserves local/offline recovery. The default Pages artifact stays local-first. The separately configured organization build uses the organization's Google Drive; live organization verification and activation are not implied by publishing the default artifact.

The deployment record above is updated only after the public Pages deployment and live version are verified.

### 0.16a integration candidate

Package version: **0.16.0**; built title: **Beam 0.16a**. Based on the public 0.15 baseline, including its 500-work hotfix. Carries forward the intake history calendar and receipt states, Location lookup and draft recovery, mobile Results, and the Last Scanned layout. Returns now distinguishes an editable exact match from a saved, read-only confirmation.

This is a branch candidate, not a public Pages deployment or a Google Drive activation.

### 0.161 inspection evidence candidate

Package version: **0.16.1**; built title: **Beam 0.161**. Carries forward the complete 0.16a candidate, including local Returns ASN splitting with original completed evidence intact. Outbound cartons and B2C Intake retain original inspection details within the existing browser retention period. No public deployment, portable archive, key management or provider changes are implied.

### Inspection-layout preflight

Use `npm run test:inspection-layout` after building for a focused inspection
layout and recovery pass. A push to `candidate/beam-*-layout` runs that
read-only preflight and the existing Returns visual checks on Linux, without
building a publishable Pages artifact. Opening a PR (including from that
branch) and merging to `main` still require the full Beam Pages workflow.
A successful preflight is not a release approval or an authorization to deploy.
