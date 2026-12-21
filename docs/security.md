# Security and safe operation

Beam’s public site is static. Default runtime policy denies connections and form submissions. Workbooks and scans stay in the browser unless the operator explicitly saves or shares a file. Do not load real warehouse data into public demos or run browser extensions you do not trust on the same workstation.

The optional [offline archive reader](inspection-archive.md) prepares a separate, explicitly scoped static cache only on request. Its installer verifies the release hashes before caching; it never caches RAW, keys, or opened inspections and does not intercept the live workspace. Opening online or offline still depends on a separately protected, origin-bound credential. There is no live revocation of distributed copies and successful decryption is not a statement of authorship.

## November and December 2026 review

- **Chrome and Microsoft Edge:** [Google’s November 9 desktop update](https://chromereleases.googleblog.com/2026/11/stable-channel-update-for-desktop_018223192.html) reports in-the-wild exploitation of CVE-2026-125350. See the [Microsoft Edge security release notes](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-relnotes-security) for Edge. Keep the approved browser channel current, including on shared workstations. A Beam deployment or its content security policy does not apply browser engine security patches.
- **Node.js:** CI pins Node.js 24.24.0, which includes the December 2026 Node.js 24 security fixes. Use the current patched 24 LTS version for CI, development, and any separately operated Beam service. The public Pages site does not run Node.js when an operator uses it.
- **Git:** the [November 2026 Git advisory](https://github.blog/open-source/git/git-security-vulnerabilities-announced-7/) covers build and source-control tools; keep self-managed Git clients and runners patched. The public browser app does not execute Git.

Continue applying browser, operating-system and build-tool updates. This review did not assess corporate workstations or optional integrations in a live tenant.

## Keeping dependency updates current

The repository includes a weekly Dependabot configuration for the root npm
manifest and GitHub Actions. It groups routine minor and patch updates; version
update PRs are limited to one per ecosystem. This configuration takes effect
from the default branch. Separately confirm **Dependabot alerts** and
**Dependabot security updates** in the repository settings; the file alone does
not enable either setting. Treat repository visibility and access separately
from update PRs. Do not auto-merge them. Keep Actions pinned to full commit SHAs
and check the upstream release, lockfile or action diff, and the exact
candidate's CI before merging. Continue checking Node, OS and browser updates
independently.

Full pull request checks and the inspection layout preflight run
`npm audit --package-lock-only --audit-level=high`. High and critical
advisories fail the check.

CI uses `npm ci --ignore-scripts`. Before each install,
`node tools/check-install-scripts.mjs` rejects any lockfile package other
than esbuild marked with `hasInstallScript`. Lockfile changes that introduce
install scripts require explicit review.

## Workflow and agent configuration review

Require explicit code review before merging changes to `.github/**` (including
workflows, `dependabot.yml` and `CODEOWNERS`) or any agent or MCP configuration.
This includes `.claude/`, `.codex/`, `.cursor/`, `.gemini/`, `.agents/`, `.mcp.json`
and `AGENTS.md` instructions that grant execution. Agents must never
automatically start repository-defined MCP servers.

Confirm Dependabot alerts and security updates in repository settings.
Confirm that the `main` ruleset requires a pull request and the `verify`
status check and blocks force pushes and branch deletion.

## Build variants and pending delivery

The default Pages build keeps `connect-src 'none'`. It contains no enabled hosted Drive or organization client. A configured provider exporter uses an isolated HTTPS origin and a message channel bound to the exact window, origin and nonce. Provider access tokens stay in the exporter or the hosted session. A configured hosted Drive build allows its own origin. The organization build allows its own organization API and validates current actor and assignment membership on writes.

Pending delivery records in browser IndexedDB contain only the approved completion projection, exact scope, consent generation and event identity. They can remain after disconnect, but require matching consent to send. Shared browser profiles can access local browser data. Google automatic creation and replacement remain pending while the existing Drive API transport lacks a verified safe write capability. The OneDrive conditional PUT path requires live verification under its configured narrow scopes. The local and synthetic suite covers consent, rejection, idempotent readback and response limits. The [provider guides](drive-export.md) describe the distinct deployment paths.

## Browser boundary and data lifetime

- Open Beam at the approved origin on HTTPS. The public app currently uses
  `https://damagedring.github.io/beam/`. Other pages on
  `https://damagedring.github.io` share that origin. Branch or path names and
  IndexedDB database names do not provide isolation. A sensitive organization
  deployment requires a dedicated trusted origin. Until an approved dedicated
  HTTPS host is ready, keep the existing Pages hostname Beam-only: do not
  publish unrelated pages, external widgets/analytics, or unreviewed scripts
  anywhere on that origin, and do not use it for new sensitive deployments.
  The organization deployment guide covers storage transfer and controlled
  response headers.
- Imported RAW and contact lookups are processed in the tab. Browser recovery
  deliberately retains eligible inspection checkpoints and saved completions.
  Pending publication and local mapping preferences are stored separately. The
  organization profile and manager history results are held in browser state. Files the worker
  saves remain wherever they were downloaded. The temporary print surface is
  cleared after the browser finishes printing or closes the dialog.
- The organization HTTP API accepts the approved completion summary and its
  original destination. RAW worksheets and contact lookup data stay local.
  Existing checkpoints and pending entries survive session loss. A new session
  may confirm or resume eligible pending entries for the same organization,
  workspace, actor and destination.
- Page CSP and application headers reduce what ordinary web content can do.
  A privileged extension, compromised browser or compromised operating system
  can access data available during inspection. Use the managed browser and
  network guidance in the [organization deployment guide](organization-mode.md).
