# Beam organization mode

Organization mode is opt-in and has its own runtime. The default Pages build remains local and does not contact the organization API. No existing personal inspection is imported automatically.

## Run the pilot

1. Use Node 22.13 or newer (or Node 24 LTS). Build with `BEAM_ORGANIZATION_MODE=1 npm run build`. Use a single service instance with a persistent, private SQLite volume.
2. Configure a Google OAuth **web client** for the organization host. Set its exact callback to `https://YOUR-BEAM-HOST/auth/google/callback`. Sign-in requests identity scopes (`openid email`), not Drive content, and the browser never receives Google credentials. Use your organization's approved Google users/audience.
3. Set `BEAM_ORG_ORIGIN` to the exact HTTPS origin, `BEAM_ORG_DB_PATH` to the private SQLite file, and `BEAM_ORG_GOOGLE_CLIENT_ID` and `BEAM_ORG_GOOGLE_CLIENT_SECRET` in the server's private environment. Optionally set `PORT` (default 8787) and `BEAM_ORG_BIND` (default 127.0.0.1). Run `node organization-server/index.mjs` behind HTTPS at the same origin. Do not expose the port, secret, or SQLite files directly; back up the private volume. In-memory sign-in sessions expire after eight hours or on restart; organization records persist.
4. Verify on the real host using synthetic inspections and approved pilot accounts before adding live operators. In particular, confirm an assigned worker can open the intended folder in Google, and a separate brand account without permission cannot open it.

## Organization and folders

- Either a brand manager or site lead can create a workspace. The creator starts as owner, then creates site × brand scopes. The owner can delegate site admins across the matching site or brand admins across the matching brand. Managers can invite workers and assign folder links only in their own scope. Workers receive only their assignments and their own completion summaries. Work as a manager requires a separate worker assignment in that scope.
- Share the one-use invite yourself with the intended verified email; Beam does not send it. Invites expire after seven days. Clipboard links carry the pending token as a URL fragment, not a server query. Organization scope returns to personal on reload or sign-out. Only explicit scope activation sends future completion summaries to Beam; personal auto-sync is not a substitute or fallback for the organization.
- A completion is captured under the assigned organization, scope and actor at Finish. The local pending entry holds the stable completion ID and summary. After reconnecting and selecting the same assignment, use the retry action to send a saved pending summary. The service verifies current membership and the original event identity before acknowledging a retry.
- The server keeps the organization, worker assignment, workflow, completion time, outcome and scan count. It does not store workbook rows, an order or SKU list, scan contents, or a Drive access token. The most recent 250 scoped entries are shown. The active assignment tags completion summaries; it does not dispatch individual orders, enforce the content of a locally loaded workbook, or hide data within that workbook.
- Create and share the worker's folder in your organization's Google Shared Drive first. A manager registers the direct folder URL for that exact site / brand / worker assignment. Beam checks that its own user can see the link and Google checks folder access when it opens. Beam does not verify the folder belongs to a Shared Drive, create folders, edit Google permissions or upload inspection files to them. A mapped link is not evidence a file was written. Review inherited sharing at the actual Drive level before using it with sensitive records.
- Member removal, transfer of ownership, history export/retention policy and automatic writing to assigned shared folders are not included in this pilot. Do not use it as a production identity-management or audit service.

## Organization Shared Drive build

Build this variant with `BEAM_ORGANIZATION_DRIVE=1 npm run build`. Serve the
built Beam app and `createOrganizationDriveRouter` from
`server/organization-drive.mjs` on the organization's approved HTTPS origin.
Route `/integrations/organization-drive/*` to that router. Register its exact
`/integrations/organization-drive/callback` URL on the organization's Google
OAuth client. The default Beam entry path is `/beam/` and the organization
link adds `?organization=<approved-locator>`.

The router takes the organization's confidential OAuth configuration and
`resolveAssignment(locator, permissionId)`. Resolve the permission ID from the
actor's own Drive grant and return the approved organization and workspace IDs,
name, and canonical profile target. Return the actor's worker target, the
manager's explicit authorized stream targets, or both as applicable. Each
target provides `driveId`, `folderId`, and `fileId`. Each worker stream also
provides its worker's `account` (Drive permission ID) and display `label`.
Return an empty manager stream list when an authorized manager has no assigned
streams. Return no assignment for any unauthorized actor.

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
