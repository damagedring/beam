# Security and safe operation

Beam’s public site is static. Default runtime policy denies connections and form submissions. Workbooks and scans stay in the browser unless the operator explicitly saves or shares a file. Do not load real warehouse data into public demos or run browser extensions you do not trust on the same workstation.

## November 2026 review

- **Chrome and Microsoft Edge:** [Google’s November 9 desktop update](https://chromereleases.googleblog.com/2026/11/stable-channel-update-for-desktop_018223192.html) reports in-the-wild exploitation of CVE-2026-125350. See the [Microsoft Edge security release notes](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-relnotes-security) for Edge. Keep the approved browser channel current, including on shared workstations. A Beam deployment or its content security policy does not apply browser engine security patches.
- **Node.js:** the [November 2026 security releases](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases/) include Node.js 24.22.3. Use the current patched 24 LTS version for CI, development, and any separately operated Beam service. The public Pages site does not run Node.js when an operator uses it.
- **Git:** the [November 2026 Git advisory](https://github.blog/open-source/git/git-security-vulnerabilities-announced-7/) covers build and source-control tools; keep self-managed Git clients and runners patched. The public browser app does not execute Git.

Continue applying browser, operating-system and build-tool updates. This review did not assess corporate workstations or optional integrations in a live tenant.

## Build variants and pending delivery

The default Pages build keeps `connect-src 'none'`. It contains no enabled hosted Drive or organization client. A configured provider exporter uses an isolated HTTPS origin and a message channel bound to the exact window, origin and nonce. Provider access tokens stay in the exporter or the hosted session. A configured hosted Drive build allows its own origin. The organization build allows its own organization API and validates current actor and assignment membership on writes.

Pending delivery records in browser IndexedDB contain only the approved completion projection, exact scope, consent generation and event identity. They can remain after disconnect, but require matching consent to send. Shared browser profiles can access local browser data. Google automatic creation and replacement remain pending while the existing Drive API transport lacks a verified safe write capability. The OneDrive conditional PUT path requires live verification under its configured narrow scopes. The local and synthetic suite covers consent, rejection, idempotent readback and response limits. The [provider guides](drive-export.md) describe the distinct deployment paths.

## Browser boundary and data lifetime

- Open Beam at the approved origin on HTTPS. The public app currently uses
  `https://damagedring.github.io/beam/`. Other pages on
  `https://damagedring.github.io` share that origin. Branch or path names and
  IndexedDB database names do not provide isolation. A sensitive organization
  deployment requires a dedicated trusted origin. The organization deployment
  guide covers storage transfer and controlled response headers.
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
