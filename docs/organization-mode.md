# Beam organization mode

The intended organization deployment is the **Organization Google Drive** variant below, on the organization’s approved HTTPS origin. The older SQLite pilot is a separate legacy runtime, not a prerequisite or an automatic substitute. The default Pages build remains local and does not contact an organization API or activate either deployment. No existing personal inspection is imported automatically.

## Legacy SQLite pilot

1. Use a patched Node 24 LTS release. Build with `BEAM_ORGANIZATION_MODE=1 npm run build`. Use a single service instance with a persistent, private SQLite volume.
2. Configure a Google OAuth **web client** for the organization host. Set its exact callback to `https://YOUR-BEAM-HOST/auth/google/callback`. Sign-in requests identity scopes (`openid email`), not Drive content, and the browser never receives Google credentials. Use your organization's approved Google users/audience.
3. Set `BEAM_ORG_ORIGIN` to the exact HTTPS origin, `BEAM_ORG_DB_PATH` to the private SQLite file, and `BEAM_ORG_GOOGLE_CLIENT_ID` and `BEAM_ORG_GOOGLE_CLIENT_SECRET` in the server's private environment. Optionally set `PORT` (default 8787) and `BEAM_ORG_BIND` (default 127.0.0.1). Run `node organization-server/index.mjs` behind HTTPS at the same origin. Do not expose the port, secret, or SQLite files directly; back up the private volume. In-memory sign-in sessions expire after eight hours or on restart; organization records persist.
4. Verify on the real host using synthetic inspections and approved pilot accounts before adding live operators. In particular, confirm an assigned worker can open the intended folder in Google, and a separate brand account without permission cannot open it.

### Legacy SQLite scopes and links

- Either a brand manager or site lead can create a workspace. The creator starts as owner, then creates site × brand scopes. The owner can delegate site admins across the matching site or brand admins across the matching brand. Managers can invite workers and assign folder links only in their own scope. Workers receive only their assignments and their own completion summaries. Work as a manager requires a separate worker assignment in that scope.
- Share the one-use invite yourself with the intended verified email; Beam does not send it. Invites expire after seven days. Clipboard links carry the pending token as a URL fragment, not a server query. Organization scope returns to personal on reload or sign-out. Only explicit scope activation sends future completion summaries to Beam; personal auto-sync is not a substitute or fallback for the organization.
- A completion is captured under the assigned organization, scope and actor at Finish. The local pending entry holds the stable completion ID and summary. After reconnecting and selecting the same assignment, use the retry action to send a saved pending summary. The service verifies current membership and the original event identity before acknowledging a retry.
- The server keeps the organization, worker assignment, workflow, completion time, outcome and scan count. It does not store workbook rows, an order or SKU list, scan contents, or a Drive access token. The most recent 250 scoped entries are shown. The active assignment tags completion summaries; it does not dispatch individual orders, enforce the content of a locally loaded workbook, or hide data within that workbook.
- Create and share the worker's folder in your organization's Google Shared Drive first. A manager registers the direct folder URL for that exact site / brand / worker assignment. Beam checks that its own user can see the link and Google checks folder access when it opens. Beam does not verify the folder belongs to a Shared Drive, create folders, edit Google permissions or upload inspection files to them. A mapped link is not evidence a file was written. Review inherited sharing at the actual Drive level before using it with sensitive records.
- Member removal, transfer of ownership, history export/retention policy and automatic writing to assigned shared folders are not included in this pilot. Do not use it as a production identity-management or audit service.

## Organization Google Drive build

Build this variant with `BEAM_ORGANIZATION_DRIVE=1 npm run build`. Serve the
built Beam app and `createOrganizationDriveRouter` from
`server/organization-drive.mjs` on the organization's approved HTTPS origin.
Route `/integrations/organization-drive/*` to that router. Register its exact
`/integrations/organization-drive/callback` URL on the organization's Google
OAuth client. The default Beam entry path is `/beam/` and the organization
link adds `?organization=<approved-locator>`.

### Dedicated host and the approved work group

For a single-organization pilot, run `node server/organization-drive-host.mjs`
on patched Node 24, behind the approved HTTPS reverse proxy. It binds to
`127.0.0.1` (port 8789 by default, or `PORT`). Set the exact HTTPS origin in
`BEAM_ORG_DRIVE_ORIGIN`, the approved OAuth web-client credentials in
`BEAM_ORG_DRIVE_CLIENT_ID` and `BEAM_ORG_DRIVE_CLIENT_SECRET`, and a fresh
32-byte base64url secret in `BEAM_ORG_DRIVE_STATE_SECRET`. The callback above
must be registered for this host. Opening the host root leads to the configured
workspace on the same tab. The public Pages build does not use this host.

Set `BEAM_ORG_DRIVE_ROSTER` to an absolute path to an organization-administered
JSON file outside `dist`. Keep it on the private host; it is configuration, not
an account database or a copy of inspection history. Example (synthetic IDs):

```json
{
  "organization": "warehouse",
  "workspace": "returns-hub",
  "name": "Warehouse Returns",
  "profile": {"driveId": "approved-drive", "folderId": "profiles", "fileId": "returns-profile"},
  "members": [
    {"account": "worker-permission-id", "worker": {"folderId": "worker-folder", "fileId": "worker-history", "label": "Worker A"}},
    {"account": "manager-permission-id", "manages": ["worker-permission-id"]}
  ]
}
```

Use the Google Drive permission ID, not email domain or display name.
Assignment is explicit; a manager has no worker stream unless explicitly given
one. The roster pins one storage authority via the profile ID binding, and refreshes
on service restart. Map only people and history streams approved by the site or
brand manager. Set and test Drive sharing for the approved group and for each
worker stream; using a Workspace domain or letting a person open some other
Drive file does not grant Beam membership. The profile is the access gate and
must be granted to the app for each worker's `drive.file` grant. The same login
must have both a roster assignment and live access to that profile, which Beam
rechecks before serving scoped data. Removing the actual profile grant blocks
subsequent access even if a roster entry still exists. Verify inherited Drive
permissions with actual pilot accounts: Beam scope checks don't override what
a person with direct Drive access can open in Google's UI.

### Personal My Drive folder

A team without Google Workspace Shared Drive can opt into selected folders in
a personal Google account. In the roster profile, replace `"driveId"` with
`"ownerId"` (the configured Google Drive owner's permission ID, **not** their
email or Google profile ID). Keep the exact profile folder and file IDs.
The app verifies that each accessed profile or stream is outside any Shared
Drive, has the exact parent and file IDs, and names only the configured owner.
The worker and manager assignments and the actor's OAuth file grants still
apply. A link or login alone does not authorize the workspace.

Keep an administrator-only parent for history. Use a separate read-only profile
folder and a distinct history folder per worker; grant access only to that worker
and the intended managers. Do not share the common history parent broadly, or
rely on Beam to hide inherited access in Google's interface. Use a separate
worker account for the read-only profile role: its owner is inherently an
editor. The personal owner retains control and can revoke access; this option
is **not** organization-owned storage. For continuity independent of one account,
keep using an organization-managed Shared Drive.

The personal binding is distinct from a Shared Drive binding and pins the
owner. Moving files to another owner, a different approved parent, or a Shared
Drive does not retarget pending inspections. Set up and verify a new authorized
destination rather than replaying old entries automatically.

The starter host uses protected history. Worker Google grants must be
read-only on their completion file; an editable worker grant cannot be used
for publication. The CLI starter supplies no writer and never writes with a worker credential.
An exact already-present completion can still be acknowledged in a read-only
destination. Do not use the synthetic or legacy worker-credential adapter in
production.

### Opt-in protected history writer: native Google Docs

For a new, separately verified pilot stream, the worker's roster row can specify
`"format":"google-docs"` with the exact native document file ID. The profile
remains JSON; existing JSON history files are unchanged and are not automatically
converted or replayed. Preprovision one native document per worker and assignment
with one tab and one paragraph holding the compact history JSON. Keep the worker
grant read-only. Tag the exact file with the normal stream binding digest.

Only a controlled host integration may supply `getDocsWriterToken`,
`docsWriterAccount` and `authorizeDocsPublication`. The server independently
verifies the separate editor's Google Drive permission ID, rechecks the
worker and pinned destination, and requires the host's durable authority to
approve the exact inspection and revision. The adapter updates the one document
using Google Docs' `requiredRevisionId`, then re-reads the preserved history.
A stale write is retried from the newer document through the outbox, with no
replacement of existing completion entries. If authority, grants or the
required revision are unavailable, do not enable production or fall back to an
unconditional Drive update. The starter cannot configure a live writer by itself.

Team draft ownership, explicit handoff, and administrator-reviewed corrections
require durable authority checked on the server, not only buttons hidden in
the browser or editable Drive files. They're not active in this host. The
personal/local Returns follow-up is separately recorded against a saved
physical count; it doesn't confer organization approval, send to customers,
or adjust inventory.

### Opt-in inspection archive

The same organization host can deliver completed `.beam` inspection files to
the approved per-worker Drive folders. Existing summary streams use their
own settings and format. Without an `archive` roster section, the host leaves
archive delivery disabled.

Add an `archive` section to the private roster. These fields bind the archive
to this roster and its approved assignments.

| Field | Value |
| --- | --- |
| `scope` | Stable archive workspace UUID for the approved access scope. |
| `mode`, `consent` | `plain` or `encrypted`, and the current positive consent generation. Enrolled worker assignments authorize the selected mode. |
| `profileRevision` | SHA-256 of the exact approved UTF-8 profile file at the pinned Drive location. |
| `workers` | Array of `{ "account": "worker-permission-id", "workflows": ["inventory"] }` entries. Workflow names are `inventory`, `outbound`, `returns`, `blind-returns`, and `b2c-intake`. Each enrolled worker's existing roster folder must be distinct and readable without edit or upload capability. |
| `manager`, `writer` | The designated manager's permission ID and the separate Drive writer's permission ID. The manager's roster assignments must cover the enrolled workers. The writer has a server credential and no Beam roster membership. |
| `masterFolderId` | Distinct folder for master generations in the same approved Shared Drive or explicitly selected My Drive owner binding. The manager needs live read access to this folder and to each authorized inbox. |
| `keyId`, `verificationKey` | Approved signing key ID and its public Ed25519 JWK fields `kty`, `crv`, and `x`. Provide the manager's verification configuration through an independent trusted handoff. |
| `recipients` | `null` in plain mode. In encrypted mode, use `generation`, `reader`, `recovery`, and the two verified `fingerprints` from the approved public recipient configuration. |
| `publication` | Set `false` to collect and review with publication held. Enable publication only on a qualified host with one authoritative archive database for the scope. |

Set `BEAM_ORG_DRIVE_ARCHIVE_DB` to a dedicated absolute SQLite path on the
host's persistent private local volume, outside the served directory.
Retain this database and its SQLite recovery files with the Drive data in the
host recovery plan. All clients in the scope use this authority. A database
copy, independent replica or another host must never act as a second
publication authority for the same scope.
Use `BEAM_ORG_DRIVE_ARCHIVE_WRITER_REFRESH_TOKEN` for the approved writer
grant to the configured OAuth application. A managed host can supply
`getArchiveWriterToken`. The grant must cover the exact inbox and master
folders. Keep the credential in private server configuration and test actual
folder and inherited account permissions before enabling delivery.

Beam reserves a Drive ID and journals the exact bytes before creating the
file. A retry uses the same ID and bytes. A verified Drive parent, storage
identity, metadata tag and media digest are required for an inbox receipt.
Provider quota or a lost grant keeps unacknowledged work waiting. Drive
holds the child and master files. The private database holds the signed head
and atomically compares the predecessor and current writer generation.
The manager reads back the committed reference and bytes.

Configure future eligible completions only. RAW files, unfinished drafts,
and past completions remain in their existing storage. Pending work keeps
its original consent, profile, destination and protection binding. The local
build and standalone archive reader continue to work offline.

### Organization router contract

The router takes the organization's confidential OAuth configuration and
`resolveAssignment(locator, permissionId, {signal} = {})`. Resolve the permission ID from the
actor's own Drive grant and return the approved organization and workspace IDs,
name, and canonical profile target. Return the actor's worker target, the
manager's explicit authorized stream targets, or both as applicable. Each
target provides either `driveId` or `ownerId`, plus `folderId` and `fileId`. Each worker stream also
provides its worker's `account` (Drive permission ID) and display `label`.
Return an empty manager stream list when an authorized manager has no assigned
streams. Return no assignment for any unauthorized actor. Honor the optional
abort signal on pending assignment lookups.

Use a single-profile JSON file validated by Beam's existing profile reader.
Workers must have read access and no edit capability on that file. Grant
workers access to their own stream and managers access only to their approved
streams. The organization establishes these permissions and the app's file
grants. The router reads file permissions with the current actor's
`drive.file` token. OAuth transactions are one-use and short-lived, and no
token is returned to Beam. Browser sessions and profile data are revalidated
on refresh. An already-loaded inspection can keep working through a network
interruption, and an offline start waits for authorization.

Provision one durable stream ID per worker and scope in the organization's
assignment data. A stream is JSON with `format` set to
`beam-organization-history`, `version` set to `1`, the canonical
`binding` returned by `streamBinding` in
`src/platform/organization-history.js`, and an `events` array. Set the Drive
app property `beamOrganizationStream` to the SHA-256 hex digest of that
binding. A stream explicitly marked `reserved` with an approved permanent
file ID can be created only through a transport that provides the
`createReserved` contract.

Automatic writes remain held with the default provider. Only supply
`conditionalReplace` after verifying that its update is conditional on the
exact provider revision read by Beam and preserves the file and its scope.
The client leaves unacknowledged entries in its existing IndexedDB outbox and
resumes matching entries when Beam is open. The organization owns Drive
history and OAuth sessions. The integration does not run background jobs.

### Login admission at the HTTPS edge

Enable admission limits before either organization deployment is exposed. At
the trusted ingress, limit the **login-start** routes:
`GET /auth/google/start` for legacy SQLite and
`POST /integrations/organization-drive/start` for Shared Drive. Rate-limit by
the peer/client identity verified by that ingress and add a service-wide budget,
shared across replicas if applicable. Do not use a forwarded value supplied by
the browser. Keep the backend reachable only by the trusted ingress; strip or
overwrite incoming client-address headers. Keep callbacks, sign-out and normal
work routes out of the login-start quota. Use a non-cacheable `429` with
`Retry-After` on limit responses; do not send the user to OAuth while limited.

The organization pilot listener also keeps an in-process cap of 12 starts per
source and 120 across the host per ten minutes. It accepts a client address
only from the socket or one explicitly configured trusted proxy. For
per-operator use behind a proxy, set `BEAM_ORG_TRUSTED_PROXY` to its socket IP,
have it overwrite `X-Beam-Client-IP`, and deny direct access to the listener.
This does not replace limits at the actual HTTPS ingress.

Budget accepted starts below the backing router’s outstanding sign-in capacity
across its state lifetime, leaving room for legitimate users. Tune the
per-source budget around shared warehouse NAT and shift starts, not one browser
in isolation. Watch rates and provider failures without logging cookies, OAuth
query strings, credentials or raw client addresses. The Shared Drive router is
mounted as a Fetch handler and does not infer a trustworthy client address from
a header; edge enforcement must be verified at the actual mount.

The legacy Node listener also has an in-process login-start limit as a fallback:
60 requests in ten minutes per observed IPv4 address or IPv6 /64, with bounded
memory and a retry hint. It uses the socket peer by default, so clients behind
the same proxy will share a bucket. If the ingress can supply a verified address,
set `BEAM_ORG_TRUSTED_PROXY` to its one literal socket IP and configure it to
**overwrite** `X-Beam-Client-IP` with a single client IP. Deny direct backend
access. An unexpected peer or missing, multiple or invalid address is rejected
on login start. This fallback is per-process; it does not replace the ingress
budgets or coordinated limits across an organization deployment.

### Activation evidence

The local suite uses synthetic assignments and provider responses. Before
enabling workers or real data, verify the following using approved pilot
accounts and synthetic inspections on the intended host:

1. The exact OAuth callback works after authorization by the tenant, with the
   approved client and scopes. Verify the real ingress login-start limit,
   retry response and normal sign-in/callback after recovery using a temporary
   low staging quota, not traffic against production.
2. A worker can read the intended profile without editing it, and a separate
   account outside the authorized assignment cannot open that workspace or
   history. A manager sees only the approved streams.
3. An authorized worker can Finish through the configured router to the
   original provider; the scoped result is read back at the committed
   revision. Confirm provider-enforced conditional replacement and an
   idempotent retry. Leave automatic writes off if the transport cannot prove
   the revision guard.
4. Record the artifact/version, host, tenant authorization, and evidence for
   allowed and denied operations without storing live records, access tokens
   or personal information.

Keep organization activation held until these checks are complete. GitHub
Pages does not provide evidence of the organization's ingress, controlled
response headers or Drive permissions.

### Host and managed browser setup

Use a dedicated, approved HTTPS origin for the app and organization API. Serve
only trusted Beam assets and API routes there. Host previews, unrelated sites,
user uploads and exporter code on other origins. Sibling paths on the same
origin share browser storage. Moving the app to another origin leaves IndexedDB
data on the original origin. Separate deployment work must verify recovery and
transfer for profiles, work checkpoints, completions, pending deliveries, blind
counts and work folders before switching users. Verify ownership of the new
hostname, DNS, HTTPS and OAuth callback registration before cutover. Rehearse
supported export and restore with synthetic work first; keep access to the old
origin and existing browser profile until the new origin's recovery is
verified. Do not clear site storage or assume a redirect carries local records.

Set these headers on Beam HTML responses at the organization's host or proxy.
The controlled Node preview and hosted runtimes use the values in
`server/http-response-policy.mjs`. Configure the same policy at the approved
Shared Drive host.

- `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(self), microphone=(), geolocation=(), display-capture=(), payment=(), usb=()`

Keep the artifact's early document CSP, use correct MIME types and preserve
`Cache-Control: no-store` on organization API and OAuth callback responses.
Terminate TLS with a certificate for the approved hostname and configure HSTS
at that layer after verifying HTTPS coverage. Keep popup exporter and identity
flows compatible with their opener requirements. Verify response headers,
framing denial, camera and print behavior on the final host. The organization
deployment administrator owns these checks. Public GitHub Pages response
headers are controlled by GitHub Pages.

Use an approved managed Chrome work profile or dedicated device. The browser
administrator keeps Chrome and the OS current, approves extensions and uses
Chrome's site access settings for extensions, including
`ExtensionSettings` runtime host restrictions where applicable. A web page has
limited visibility into browser extensions. Follow the approved URL and
certificate identity on warehouse Wi-Fi. A hostile access point can still
observe traffic metadata, and a VPN does not change extension privileges.
Escalate certificate errors to the administrator. Trusted interception roots
can decrypt otherwise valid HTTPS traffic.

Workers open the approved organization URL, authenticate when needed, and
inspect as usual. Revocation and expiration stop further publication once
observed. If a restored assignment is verified before the OAuth grant expires,
Beam establishes a new session generation. An interrupted response can follow a completed remote write. Beam
keeps the original pending event and confirms it by readback under matching
current authorization. Organization and Drive permission changes remain
independent checks, with the provider's revision guard at the point of commit.

### Draft autosave cadence candidate

The draft scheduler is source-only and intentionally not connected to a browser route. Its test boundary is five seconds of quiet or thirty seconds of continuous changes, whichever comes first; unchanged revisions do not send. The completion queue is separate and does not wait for the draft timer. Offline retries never update the saved timestamp without a matching readback.

Prior to any real draft upload, the organization host must enforce a durable owner/lease and a revision fence on finalization, provision an explicitly scoped draft destination, and prove restart/reload recovery and account switching. The scheduler carries revision IDs, not workbook contents, and by default declines to send. The existing browser build, local recovery and completion record format do not change here.


### Capacity and pending work

The active format is bounded by 5,000 events and 2,000,000 UTF-8 bytes, with
Google Docs also limited to 900,000 UTF-16 units including the final newline.
The proposed encoded event counts toward admission. Near capacity means any
measure at 90% of its limit; it is not a prediction of days remaining.
Workers use approved read-only access, including in explicitly selected personal
shared folders. The administrator verifies assignment, exact storage and the
separate writer; giving workers edit access does not fix publication.

When the provider cannot fit a new summary, a locally committed completion
stays queued for its original destination; Beam does not claim it was published.
Outbound and Inventory keep durable drafts. With the optional archive
integration, an authorized worker can reopen an Inventory draft from Home
after verifying the original workbook and the exact approval binding.
Work saved before that binding was recorded may need the original workflow
and reference to recover. The global pending budget remains 150 entries or
50,000,000 bytes. If there is
no space to queue a new organization completion, Finish cannot sign off or
retire the draft. A future segmented stream and searchable manifest would need
authorized exact target provisioning, cross-segment lineage, crash-safe
rollover, manager queries and queue continuity; this version does not roll over.
An Inventory draft save can trail scan feedback by one bounded batch. A browser
terminated during that interval may lose its uncommitted tail.
