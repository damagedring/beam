# Optional Google Drive export and auto-save

Beam's normal GitHub Pages build is local-only and never loads Google libraries or calls Google API endpoints. The manual workflow creates **one new work-only JSON file per explicit user request** in the selected Google account's My Drive root by default, or in one explicitly selected folder when Picker is configured. It doesn't replace a file, request broad Drive/list access, or make a browser download. It's a work snapshot, not a synchronization service. The separate, opt-in auto-save mode writes completed inspection logs during an authorized session. Employer or workspace policy still applies.

## Deployment prerequisites

1. Choose **two distinct HTTPS origins you control**, e.g. `https://beam.example.com` and `https://export.example.com`. Set origins exactly, without a trailing slash or path. Never host the exporter under a path on the Beam app origin. Do not share cookies, frames, sign-in state, or other applications on the exporter origin. Use a dedicated origin without analytics, a service worker, untrusted scripts, or user content.
2. In a Google Cloud project enable Google Drive API. Configure the OAuth consent screen/audience (with the required published app, policy, or test-user setup for the intended users). Create an **OAuth 2.0 Web application client**. Its Authorized JavaScript origins must include the exact **exporter origin**. No OAuth client secret, API key, refresh token, redirect endpoint, or server is used by this token integration. The Web client ID is public configuration. Grant only the `https://www.googleapis.com/auth/drive.file` scope. Organization policy may still block the client.
3. A configured Beam app must be allowed to open the cross-origin exporter, and the exporter must be allowed to open the Google authorization popup. Serve **neither** origin with `Cross-Origin-Opener-Policy: same-origin` / `Cross-Origin-Embedder-Policy: require-corp` for this path. A compatible deployment must preserve the cross-origin opener only until the exact-origin handshake. Use the popup-compatible COOP guidance from Google for the exporter; validate the final response headers and opener behavior on target browsers before release. Set `Content-Security-Policy: frame-ancestors 'none'` as a response header on the exporter if supported (meta cannot enforce it) in addition to its built-in CSP, not instead of it. Set `X-Content-Type-Options: nosniff`, and serve `.mjs` as JavaScript.

## Build and verify, without changing the standard workflow

```sh
# Normally off. Existing release workflow doesn't set these values.
npm run build

# Optional configured pair. Example values are placeholders.
export BEAM_APP_ORIGIN=https://beam.example.com
export BEAM_DRIVE_EXPORTER_ORIGIN=https://export.example.com
export BEAM_DRIVE_OAUTH_CLIENT_ID=123456789012-example.apps.googleusercontent.com
npm run build
node tools/build-drive-exporter.mjs
```

Deploy `dist/` only to the Beam app. Deploy `dist-drive-export/` separately at the **root of the exporter origin**. Never copy exporter files into `dist/`. If not configured, Google Drive settings explain why connection and manual save are unavailable. A standalone visit to the exporter is inert. Publish both outputs using the same configured pair.

Before enabling for actual work, verify with synthetic RAW and a test Google account in the real staging browser:
- The **main app** still has `connect-src 'none'`; it never loads GIS or speaks to Google APIs. Existing manual work downloads and local browser recovery remain available.
- After explicit approval, a one-time random handshake checks both exact origins, both window identities, nonce, and one message port. The isolated window releases its opener after handoff. Closing or timing out does not retry. Verify browser popup behavior and Google token popups on Chrome and Edge; check Safari if supported.
- The user selects a Google account and consents. The client requests only `drive.file`. It doesn't save OAuth tokens, access unrelated Drive files, or upload reference RAW, customer-lookup lists, or source file labels. Inspect the resulting JSON and restore it against the matching reference files using the existing record-only restore flow.
- Confirm actual My Drive file creation and the final file link for a small file (multipart) and for a test work snapshot over 5 MB (resumable initiation + one PUT, 50 MB existing work ceiling). For resumable uploads, the browser must be able to read the Drive `Location` response header via CORS. A resumable response that is inaccessible or on an unexpected endpoint is rejected, not broadened or proxied.
- A network failure after transferring bytes can be ambiguous. The page reports that it cannot confirm the result and instructs the user to check Drive before retrying. It does not claim success without receiving a well-formed file ID. The exporter doesn't clear dirty status or turn on synchronization.

## Google primary references

- [GIS web OAuth token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
- [GIS JavaScript OAuth API](https://developers.google.com/identity/oauth2/web/reference/js-reference)
- [Web client ID, CSP and COOP setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
- [Drive API scopes and authorization](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Drive upload types and resumable upload contract](https://developers.google.com/workspace/drive/api/guides/manage-uploads)

## Optional worker-selected folders

Picker can be configured in the isolated exporter so each worker can choose a folder their own Google account is invited to, or a folder in a Shared drive they can use. An invitation alone does **not** authorize creating files; view-only access, expired authorization, Google org policy or lack of Picker per-file grant can block the operation. The exporter confirms `capabilities.canAddChildren === true` for the selected non-trashed folder using the same access token before enabling the final save button. Drive still checks permissions at creation time.

Enable Google Picker API in the **same Google Cloud project** as the OAuth client. Create a restricted **browser API key**, allow only Google Picker API use, and configure allowed HTTP referrers for the dedicated exporter and the Google Picker iframe per Google's setup guide (including `https://docs.google.com/*` if required). Supply the public browser key and numeric project **number**:

```sh
export BEAM_DRIVE_PICKER_API_KEY=PUBLIC_BROWSER_RESTRICTED_KEY
export BEAM_DRIVE_PICKER_PROJECT_NUMBER=123456789012
node tools/build-drive-exporter.mjs
```

With neither value configured, the exporter keeps its root-only workflow. With both set, choose either My Drive root or the folder workflow. The folder workflow asks Google Picker for exactly one folder, checks permission with `supportsAllDrives=true`, and shows the folder's Drive-returned name plus a sharing notice before explicit creation. Creation sets exactly that folder as parent and supports Shared drives. It never changes folder or file sharing, stores a favorite folder, requests wider OAuth scope, or falls back to a personal folder after an error. Child rules of the chosen folder may apply to the created file by default. A resource key, if supplied by Picker, stays in the export window and is used only in Drive request headers.

Validate actual Google Picker CSP requirements and workflow before production. Test a writable shared-to-me invite, a viewer-only invite (must not create), and a writable Shared drive folder with the corresponding accounts. Mock tests do not establish end-to-end Google account access, organization consent, or folder visibility.

- [Picker web deployment and API key restrictions](https://developers.google.com/workspace/drive/picker/guides/web-picker)
- [Shared drive support and request parameters](https://developers.google.com/workspace/drive/api/guides/enable-shareddrives)
- [Drive file capabilities and parent fields](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)
- [Drive link-sharing resource keys](https://developers.google.com/workspace/drive/api/guides/resource-keys)


## Inspection history sync (opt-in preview)

Set `BEAM_DRIVE_AUTOSAVE=1` when building **both** artifacts. In this preview, Settings → Reference Data → Cloud drives → Google Drive offers **Enable auto-sync**, with **Sync now** and the **Auto-sync** toggle available after connection. The previous one-shot work snapshot is not exposed in this mode; local work downloads and the flag-off manual exporter are unchanged.

- The default name and My Drive require no extra inputs. Optionally edit the history filename or, if Picker is configured, select a writable folder (including an invited folder or Shared drive folder). Shared folder selection requires a separate confirmation; the resulting file inherits that folder's sharing rules. No fallback to My Drive, no migration of files from an earlier folder, and no modification of sharing permissions. Pick the folder again when reconnecting. A same-folder filename change applies to the same managed file on the next sync. Filename preferences and opaque writer/reserved file IDs can stay in this browser; OAuth credentials do not.
- Access granted means the scoped session is connected, not that any data has been transferred. Only newly completed Returns, Outbound or Inventory inspections since connecting enter the queue. Each completion retains its timestamp and enters one tagged JSON file in the chosen folder. It is not a restore file and does not contain RAW, lookup rows, names, addresses or free-text notes. Files from the earlier per-completion pilot are untouched.
- Auto-sync off queues eligible completions in memory; **Sync now** explicitly sends them. It checks the existing file without creating an empty file when no history is pending. If an upload response is lost, the same completion ID and reserved file ID are used to reconcile a retry. After connecting, **Return to Beam** requests focus on the original Beam tab without disconnecting. If the browser leaves the connector in front, use its tab switcher and leave the connector open. Disconnection, reload or expiry stops the link and discards the unsent queue; regular local inspection records are unaffected. No sync while the app is closed.
- The preview is single-writer: the browser profile which establishes the history file updates it and uses Web Locks to serialize its tabs. Sharing grants others access to the file under Drive's rules, not simultaneous multi-device writes. In a shared folder use one designated Beam writer, not multiple Google accounts. Wrong-writer, ambiguous discovery, moved or invalid reserved files and the size ceiling stop synchronization rather than overwriting a different file. Never rename or adopt a file solely because its filename matches.
- Before use with real work, test the selected account, intended folder and access in the deployed origins. Check two completions on the same file ID, a shared writable folder, a read-only rejection, loss of upload acknowledgement, reconnect and the target browsers. Keep the default Pages build off.

## Import a reference file from Google Drive (Picker-enabled pilot)

When Picker is configured and the scoped Drive session is connected, Reference Data offers **Import from Google Drive**. Choose one XLSX, XLSM or JSON file in the authenticated Drive tab. The isolated connector downloads only that file with the existing per-file scope and hands the bytes to Beam's normal file importer; it does not send reference bytes to Drive or add them to the inspection history. The browser applies its usual profile review, reference replacement and data validation. Workbooks are limited to 30 MiB and profiles to 2 MB. Native Google Sheets, unavailable downloads and permission failures are not silently converted or bypassed. Local import is still available. The root-only preview does not show this action.

## Optional hosted session preview

The preview that uses a separate exporter tab remains unchanged. A separate
same-origin server build lets the Google sign-in tab close after consent while
the open Beam tab continues sending newly completed inspections. It is a
My Drive-only pilot, not the Picker/Shared Drive build. The history filename is
`Beam-inspection-history.json`. Server-side tokens are memory-only, use
`drive.file` only, and expire after at most one hour; there is no refresh token
or cookie carrying a Google token. No old inspections are sent. Close Beam
itself and no further inspections can be submitted. Unsynced work is still
subject to the existing local recovery behavior; do not rely on browser shutdown
for a pending upload.

Build with `BEAM_DRIVE_SESSION=1 npm run build` and serve with
`node server/index.mjs` behind HTTPS on a single trusted private instance.
Set `BEAM_DRIVE_SESSION_ORIGIN` to the exact HTTPS origin,
`BEAM_DRIVE_SESSION_CLIENT_ID` and `BEAM_DRIVE_SESSION_CLIENT_SECRET` to the
authorized web application OAuth client, and
`BEAM_DRIVE_SESSION_STATE_SECRET` to a separately generated 32-byte base64url
secret. Register the exact HTTPS `/integrations/google-drive/callback` URL in
that client's Google Cloud project. Do not log callback queries or publish
server credentials. Keep the current Drive preview separately until validated.
Start with a synthetic test account and empty destination. Existing history
from the old exporter is not adopted or migrated; the same authorized Drive
folder must not have competing writers. Verify a real consent flow, time expiry,
and two completions after closing the sign-in tab on target browsers before use.
