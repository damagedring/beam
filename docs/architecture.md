# Beam architecture

`src/app.js` assembles the native modules and remains the owner of the active Returns work envelope and reference import lifecycle. `app/navigation.js` owns the active screen and applies the corresponding `hidden` and `inert` state. Search selection, dialogs and animation state live with their views. Navigation never creates or moves an inspection event. `app/command-bar.js` owns the logo’s quick-navigation dialog, reads the home menu labels and dispatches identifiers to the normal workflow entry points. It does not route product scans.

| Change | Owner |
| --- | --- |
| Returns scan submission, undo or reset | `features/returns/scan-commands.js` owns event mutations and calls the workbench's routing and display callbacks. `domain/reconcile.js` classifies input and owns the incremental index. Initial assignment, automatic routing and manual reassignment retain separate verdict rules. |
| Outbound or Inventory scope, undo or completion | `features/cartons/model.js` owns in-tab work per workflow and order. It tallies counts by carton and maintains an order-wide projection. `domain/carton-verification.js` indexes immutable reference groups and preserves barcode precedence over SKU. Immutable Single order and DAS search projections reference the same orders; neither creates work records. The carton workspace owns the selected scope and scan admission. `features/cartons/inspection-view.js` paints Last Scanned, Results and Recent inputs from projected data and calls back to the workspace for case edits. The receipt reel and detachable carton slips own navigation and focus restoration. |
| Managed Outbound loose-carton recheck | `features/cartons/loose-box-recheck.js` owns the pure held-multiset decision. `model.js` keeps exact retained scan IDs and closed groups, and stages removal actions without applying them. `drafts.js` writes the managed draft and append-only action evidence under the existing checkpoint CAS; the workspace resumes only after the persisted revision and action evidence are read back and the selected run remains current. `managed-loose-ui.js` contracts onto the shared status location and owns transient input/animation only. |
| Reference workbook or profile schema | `import/workbook.js` reads and validates local files. `import/mapping/profiles.js` validates columns, matches saved header names and preserves existing profile formats. `features/cartons/reference.js` matches and validates each optional workflow connection separately. The workbench coordinates review, apply and profile persistence. |
| Read-only source-table provenance | `domain/source-projection.js` keeps bounded literal imported cells in WeakMaps keyed by normalized row identity; no serialized or provider schema changes. The shared inspection table projects only retained scan evidence and recorded actions against unambiguous scoped source rows. |
| Browser scanner, audio, storage or print | `platform/inspection-input.js` binds the workflow's keyboard policy to the pure timing parser. `platform/scan-audio.js`, `platform/indexed-recovery.js`, `platform/reference-fingerprint.js` and `platform/print.js` contain the corresponding browser effects. |
| Returns recovery | `features/returns/recovery.js` coordinates reference and lookup fingerprints, scoped ASN checkpoints and restore confirmation. Outbound `features/cartons/drafts.js` owns checkpoints and coordinates admission with the completion repository. Inventory work uses `features/cartons/inventory-checkpoints.js` for batched browser-local saves; the completion repository owns durable revision checks and atomic finish/cleanup. |
| Product identity, report or label | `components/product-identity`, `components/print` and `components/product-labels` own markup and component styles. Code 128 encoding, label planning and brand normalization are in `domain/`. |

The Returns work envelope stores one copy of each scan. `features/returns/work-session.js` applies a local ASN split in one work-envelope mutation; `work-split.js` owns evidence and scope admission, and `work-folder-split.js` owns the action confirmation and folder preconditions. The operation never rewrites a prior sign-off or changes ASN assignment. Views derive render data and can keep input drafts, focus targets and disposable timers. Returns reference change invalidates the domain index and related fingerprints. Carton reference replacement creates a new index for that workflow. Compatible Outbound replacement reapplies captured events against the refreshed planned quantities. Inventory replacement starts a new in-tab work map. Undo updates the same carton ledger and preserves the ordering of surviving events.

The build in `tools/build.mjs` lists every shipped file and stylesheet in order. All literal relative JS imports and re-exports resolve within the allowlist and receive one shared revision. The build rejects domain imports outside the domain and private imports between features. Components and platform adapters communicate through explicit contracts assembled by the workbench.

The default artifact serves static files and processes workbooks and inspection records in the browser. Local fonts and license notices ship with it. Development tools, fixtures, tests and the optional exporters have independent paths. Exporter configuration uses deliberately supplied distinct HTTPS origins and retains the existing consent and one-use message boundaries. [Drive export](drive-export.md) and [OneDrive export](onedrive-export.md) describe the packaging inputs.

The bundled Cry Later workbook and mapping profile are exact copies of the two approved synthetic distribution files. Review both together when refreshing them: shared ASN, SKU and barcode identities must match the distributed workbook, while older inspection evidence must never be rewritten. The browser parity check exercises loading the built-in example, recovering one scan, then reconnecting the distributed-equivalent profile and XLSX.

## Local completion storage

Outbound and Inventory share a repository injected by the app composition root. An opaque local workspace and a workflow own references, which identify the workbook bytes and their resolved carton interpretation. A run pointer chooses the active run for each reference. A deliberate new-run command changes that pointer and leaves prior completed work within the same original retention window. Historical reads can resolve a matching legacy completion that was never opened, without saving a new copy. Existing carton mapping profiles keep their current format in the default workspace. Other workspace contexts have separate validated mapping entries.

Completion records carry a schema version, a write revision, and stable event identifiers. Lightweight summaries store the per-scope progress and identify saved Inventory counting methods. The repository checks the current run and Location method in the transaction that writes a completion and its summary. Selecting a scope waits for applicable summaries before enabling scan input. It replays only the selected completed scope, and discards a replay if the full record cannot be applied.

A supported older completion is matched with its original workbook and scope fingerprint and copied with its original completion time. Deterministic event IDs preserve repeated scans, and one migration marker makes the source idempotent across retries and tabs. Migration reads the authoritative source within the same transaction as its writes. The confirmed browser-wide clear removes sources, copies, summaries, and run pointers in that same store. A stale operation cannot recreate an old completion after clear.

Outbound checkpoints are owned by workspace, order, carton and attempt. Live references also bind the checkpoint to a run. Starting a new run excludes earlier run checkpoints from resume. A checkpoint made without a live reference keeps its saved carton as a temporary baseline until compatible picking data is connected. When a Finish commits, the same transaction records the exact checkpoint revision it supersedes. Recovery checks that revision before offering the draft, and cleanup compares the revision before deletion. An unsuccessful opening read does not authorize a new carton attempt; reselecting the carton retries admission. Successful empty/current reads are pinned until deliberate refresh, preventing another tab’s later checkpoint from changing the open attempt.

Inventory checkpoints contain only accepted scan events and are scoped to workspace, exact reference interpretation, current run, Location and optional carton. Reconnecting the same reference and selecting the same scope restores unfinished events in scan order. The repository refuses stale revisions and overlapping whole/box methods; a successful Finish removes only its own checkpoint in the completion transaction. Undoing the last scan removes that checkpoint. Checkpoints are not historical completions, exports or provider deliveries, and expire after 30 days without a write.

The current Outbound reference fingerprint includes the effective case input and catalog pack. An older completion can migrate when its events replay with the same product and quantity. The migration preserves the creation time and original event identifiers. If an earlier interpretation cannot be verified, the original completion is retained and operators can start a new run. Independent order demand has a separate lifetime.

Organization ASN recovery uses the completion database so a worker's original Finish, correction history, effective checkpoint and both outbox admissions share one transaction. `features/returns/connected-completion.js` checks the current assignment and original archive, then uses the normal delivery projection. A version fence closes older writers before copying the selected organization checkpoint. The import marker survives a discard to prevent replay after interrupted cleanup. Local Returns keeps its existing store. A worker history acknowledgement and the exact inbox receipt are independent. Both must match before another revision is admitted. A summary alone never reconstructs an original. The app supplies the Returns journal resolver to the completion store. During the same write transaction as cleanup it checks the active checkpoint pointer, draft revision, published evidence and both receipts before retaining the referenced head and proof. Finish releases that predecessor for ordinary retirement.

Scoped Returns checkpoints retain the working ASN baseline, work envelope and workspace. The default workspace can read the prior format with the same saved revision and timestamp. B2C Intake has its own workspace and profile scope, receipt attempt and event timestamps. Its default workspace reads existing Intake history in place. A Returns box-collection acknowledgment is optional per-work metadata scoped to the exact ASN, product, scan IDs and comparison evidence. It travels through the same validated work envelope; it neither changes scans nor grants inspection completion.

## Scoped delivery and the camera

The organization archive adapter is optional and explicitly bound to an approved
worker, scope, profile revision, inbox, storage destination, protection mode and
consent generation. The completion transaction can enroll its archive obligation
alongside existing summary delivery. The shared outbox reserves bytes for the
evidence, then replaces it with exact packaged bytes before sending. A receipt
must match the captured binding, delivery ID, workflow, revision, size and digest.
Configured Intake uses a scoped workspace in the completion database so the
last accepted scan and its obligation can commit together. The existing local
Intake database remains the source for local work.

The configured host binds the archive service to the private roster in
`server/organization-drive-archive.mjs`. The Drive transport verifies the
reserved ID, parent, storage authority and downloaded media. The Drive
journal retains immutable delivery identities and pending bytes, then records
validated receipts. The publication journal checks the active writer
generation and predecessor inside one SQLite write transaction. Signed
checkpoints reference master files in the approved Drive folder. Manager
clients read the master and committed reference back with their independently
configured verification key. They retain collection cursors and public trust
locally. The isolated provider shares the transactional head contract.
The release admits plain files only. The local exchange and manager reject
protected operations before reading a key. Delivery validates the bound
generation and packed bytes before sending. An incompatible assignment
retains pending evidence and cannot authorize a summary fallback.
Actual Drive permissions and the host's storage authority require provider
qualification.

`app/completion-delivery.js` captures the authorized destination and projects an inspection to a provider log or an organization summary. `platform/completion-deliveries.js` owns the versioned local outbox. Carton Finish and delivery enrollment commit in the same IndexedDB transaction. Returns records an exact completion journal and its pending delivery together, then reconciles the journal against matching work evidence when restoring the inspection. The queue is bounded by entry count and bytes. Enrollment failure keeps the local result and surfaces a warning.

Only the captured provider, account, destination and consent generation can send an entry automatically. Explicit retry after reconnection can select old entries for the same verified destination. An organization entry also carries its original assignment and actor in that destination key. Stable event IDs survive transport loss. Local Finish, provider readiness and provider acknowledgment are separate states. Delivery retention across loss of authorization lasts as long as browser storage retains the pending record.

`platform/camera-session.js` owns the acquired stream, decoder and scheduled callbacks for one scan session. `platform/camera-scan.js` binds the session to the visible inspection. The camera-independent `platform/scan-dock.js` owns the measured dock, temporary insets and listeners shared by inspections and intake. Its owner-supplied AbortSignal cancels listeners, timers and animation frames and removes temporary styles. Frames are decoded locally by `platform/camera-decoder.js`. Scope changes and page exit close the session and dispose its resources. Pending permissions and decoder loads can return after closure, at which point the closed session releases their results.

`features/returns/activity-panel.js` owns recent and historical activity controls. For blind Returns, `features/returns/physical-count.js` owns record scope, grade review and export admission. `features/returns/physical-count-export.js` checks that the invoking context is still current across the asynchronous workbook load and carries out the download; `export/physical-returns-xlsx.js` builds the workbook. `features/returns/discrepancy-view.js` owns the related preview and focus. The mapping import controller coordinates the transaction. `import/mapping/dialog.js` owns dialog lifetime, and `import/mapping/profile-preferences.js` owns profile-specific display and output settings.

## Performance checks

`npm run test:perf` exercises the same 60,000-row synthetic fixtures for Returns and Outbound. It checks identity and quantity at every scan, times synchronous submission separately from a rendering opportunity and records long tasks, retained heap, DOM counters and receipt navigation. The scan thresholds leave room for browser scheduling and cold startup while checking each 200-input window. Two animation callbacks allow a rendering opportunity. Physical display and scanner latency require device measurement.

A separate Returns longevity case targets the Default build in CI. It sends 3,000 scans through the form in separate browser tasks with 3× CPU throttling, requires repeated real IndexedDB checkpoints, and verifies final counts and scan/audit IDs. Peak main-thread task and cumulative blocking share have explicit budgets; the summary and raw durations are retained with the run. This is not a time estimate for warehouse hardware.

The Returns recovery adapter takes a validated work envelope from the work-delta owner and serializes the scoped wrapper once. The scoped checkpoint and exported work-file formats remain unchanged. Reference verification and exact UTF-8 size gates still apply.

The history case exercises one append through the bounded OneDrive reader at 100, 10,000 and 30,000 entries. It checks one media read, the conditional write, exact append order and unchanged existing content. The 30,000-entry case includes parsing and re-encoding roughly 8.7 MB and uses a 350 ms local processing budget. Provider and network latency have separate lifetimes. One replacement represents one confirmed event in the current transport.

## Reviewing module size

Aim for about 200 lines per cohesive implementation module. Above 300, check cohesion; at 500, record responsibilities and extraction options in the work review; at 800, retain only a documented, reviewer-approved exception with the owner, rationale, alternatives, risks and next review trigger. Review tests, CSS, markup, translations and schemas by type rather than counting them like imperative logic. Keep generated and vendored files in a separate integrity inventory. Do not compress code or split one responsibility merely to change a number.

Maintenance reports a structural-review band from the greater of physical lines and non-whitespace source characters divided by 60. This second measure surfaces compressed code: removing line breaks or indentation cannot hide a dense module. The divisor is a review scale, not an enforced line width or a complexity score. Counts use JS string length (UTF-16 code units); comments and literals count, and a long literal is not grounds on its own for an extraction. For rollout, inspect the named dense modules and changed-file character/line deltas, including lines over 200 characters and the longest physical line. Review cohesion against the code and record the owner’s decision; metrics do not fail CI. Dependency, build, integrity, type, behavior and reviewed visual checks still apply.


### 0.15a structural review

| Reviewed owner | Decision and next review trigger |
| --- | --- |
| `app.js` | Keep the composition and active Returns envelope together in this release. Extract an explicit lifecycle adapter before adding another independent reference or recovery source. |
| `features/cartons/workspace.js` | Results, history and Last Scanned rendering move to a view owner. Keep scan/selection admission, case changes, checkpoint and completion duties connected; review again when adding another workflow or replacing the shared scope lifecycle. |
| `features/returns/search.js` | Keep the existing search and folder selection/focus flow intact for this release. Review query/index and reel-view boundaries when changing retrieval or adding another selectable result type. |
| `styles/workspace-foundation.css` | Active baseline for the workspace, including initial control tokens and cross-workflow selectors. Its internal layer names and first source-group position are cascade contracts, not evidence it is safe to remove or flatten. Extract only scoped ownership with computed-style and visual evidence. |
| `styles/inspection-overview.css`, `features/returns/scan-workbench.css` | Declarative cascade reviewed by selector ownership, not function size. Keep the accepted geometry intact; rehome feature-only declarations when their source rules change, with computed-style and visual evidence. |
| `tests/browser/examples.flow.spec.mjs` | Separate catalog/Location and Last Scanned end-to-end coverage into `examples-identity.flow.spec.mjs`, with reusable synthetic-data entry in `examples-fixture.mjs`. Preserve the scenario assertions in both suites. |

`ui/action-confirmation.js` owns the shared in-app confirmation and Enter guard. Async callers keep authority over the reviewed scope or revision; beforeunload remains browser-owned, for protecting unsaved work during a tab exit.


### 0.15a consolidated inspection follow-up

The Returns completion presentation is a view of existing state, separate from
authorization and durable execution. Explicit size review retains the cohesive
carton workspace coordinator (active scope, draft/finish ordering), Returns
search (one selection/route policy), and workbook/mapping orchestration
(transactional admission and cancellation). Pure column recognition, cross-sheet
candidate calculation and versioned history/report projection are separate. Extract
further only when a state or effect owner can be moved with its independently
testable contract, not to reach a count.

### Captured local inspection history

Outbound draft keys continue to scope carton attempts. The draft job ID remains stable until the existing new-run or discard boundary. `features/cartons/action-ledger.js` owns chronological accepted scan, quantity correction, undo and inner-box actions. The draft stores new action rows in the same optimistic checkpoint transaction as its existing effective scans. Compatible reference changes reuse that attempt; a new round has a different identity. Finish writes independent effective results, minimal comparison/rules and 25-action pages in the existing completion and delivery transaction, with exact draft cleanup afterward.

Checkpoint changes and Finish admission share a per-carton, same-origin Web Lock. A newer durable revision of the same work cannot be signed off by a stale tab, and an exact completion receipt also guards writes if cleanup was interrupted. An independent attempt does not consume another tab’s drafts. A browser that cannot coordinate must not start persisted Outbound capture. Old checkpoints can continue with explicitly partial history. New action-backed draft versions cannot be claimed by an older app whose cleanup would not remove dependent action rows. The existing completion database upgrades in place; older writers release their connections on version change and cannot reopen them for sign-off. Keys, saved completion data and unfinished drafts remain. Reverting assets alone to 0.16a does not restore its completion writer.

A known damaged action stream retains valid effective scans and the identifiable prefix; its exact draft revision governs repair. Device quota blocks Finish without reclassifying the error as a delivery failure. No comparison or historical action is replayed against a later workbook.

`features/returns/intake-store.js` writes the original product-only plan once, with the first accepted event. Its ledger still uses the existing workspace/profile/run and newest-first event pages. The last accepted product is the existing completion boundary; the original labels, accepted sequence and captured values remain separate from live lookup and stamps. Evidence-bearing receipts use a new compatible-reader schema to fence older writers. History validates the selected revision and product membership and reads at most 100 events in a selected page. Missing, outdated, clipped, expired and partial details are not treated as fresh or completed work. Existing local retention and provider projections are unchanged.

### Local master archive

The standalone archive reader owns the manager entry and read-only navigation.
`src/master-archive/manager.js` is the operation boundary; it does not open
IndexedDB, change profiles, or send provider work. Its format, journal,
reconciliation, projection and bounded ZIP reader are independent of the UI
and of live scan state. Keep native single-inspection validation in the
existing local archive exchange. The master may retain a byte-exact child
representation without admitting any facts, and a journal decision cannot
replace validation of the selected original.


### Managed loose-carton candidate boundary

An explicitly enabled local Outbound profile supplies a target capacity and a
literal Next Box command. Capacity is advisory and never infers a physical
boundary. The active attempt pins its command settings; an earlier closed
group is not reinterpreted. The opt-in draft uses schema version 4 so a prior
reader cannot accept an unfamiliar managed draft as ordinary editable work.
Legacy bracket and FULL events retain their existing formats. When an
unplanned Each scan is retained in the active group, model admission refuses
normal mutation and Finish. Reopening the exact checkpoint reconstructs the
hold before ordinary input is enabled. Recheck progress itself is disposable;
reopening starts the physical recheck again. Product counts are reconciled
against the saved reference and preceding retained observations; separated
items keep their original scan and undo evidence. Completion stages the final
box-close action without changing the active draft before a successful Finish.

Outbound and Inventory support a single local, selected-scope
changed-reference reconciliation; it does not
replace the connected workbook, global source index, reference/run identity,
profile mappings, demand or siblings. The original physical observations
remain immutable. See the managed Inventory evidence below.


### Managed Inventory evidence

Inventory's opt-in managed path uses checkpoint and completion schema 3;
legacy Inventory formats remain strict Each-only. `managed-inventory-record.js`
replays the original scan evidence, explicit case quantity, box boundaries,
undo and exact held-group reconciliation against the retained observations.
A held group accepts no ordinary scan, undo, completion or boundary mutation.
The checkpoint transaction stores the exact revision and evidence digest in
its summary; managed copy restoration after loss of a body requires that
digest and matching independently connected reference. Detached locally
recovered work can recheck against its retained working reference. The
recheck CAS and completion cleanup share the Inventory repository's exact
reference/run/generation scope, unlike outbound's separate draft store.
Managed completion retains the final staged boundary, local comparison
snapshot v4, and portable managed Inventory version 1. The portable record
redacts unknown original input and preserves original observation provenance,
FULL quantity, grouping and separation audit. Managed corrections are refused
until the correction contract can preserve this evidence; legacy corrections
continue unchanged. Managed physical grouping does not infer box membership
from bulk paste, so bulk paste remains available only in legacy Inventory.

Managed Inventory version 2 uses explicit checkpoint/completion schema 4 and a
distinct scoped work-copy format. The selected worksheet is parsed without
saving mappings; its exact Location or carton rows are isolated from the
original source. The candidate must preserve every previously retained scan's
identity, unit quantity, expected allowance and product readout; contradictory
identities, command aliases or a candidate that cannot resolve a held unknown
are rejected for application. At most one alternate reference applies per work
scope. The deliberate candidate choice begins physical recheck, not an unlock.
The final CAS appends an original→effective reclassification action and exact
reconciliation together, with before/after SHA-256 scoped row digests. Recheck
cannot rewrite the original unknown observation; changed rows become effective
only on verified persisted success. The original run identity remains the
authority for recovery. Reopening exact local copies and completed records
validates the effective reference digest and reconstructs only that scope.
Portable Inventory version 2 preserves reclassification chronology and hashes
without workbook bytes, unrelated rows or formerly-unknown raw inputs.
Organization-admitted scopes still cannot apply an alternate RAW.

Outbound scoped reference drafts and completions use schema 5, with a version 2
complete action manifest. The draft keeps original independently reconnectable
carton rows and the separate effective candidate rows; copy and exact revision
CAS verify both original and candidate scoped digests and the persisted action
prefix. The reclassification action binds the original retained Each scan ID,
original open group and new effective product identity; original scan product,
input, time, quantity and outcome remain immutable. A later ordinary scan
records its effective product and explicit FULL quantity in the same ledger.
The selected scope's effective rows change only after physical recheck and
verified persistence. All other source rows, original workbook/run identity,
profile mappings, order demand and closed scan evidence remain unchanged.
Order coverage uses only the selected scope's validated expected-quantity delta.
A detached local work copy preserves the candidate and original evidence, but
Outbound still requires reconnecting the exact original RAW before Finish.
Scoped completion and portable archive checks require complete version 2 action
coverage; original unknown input remains redacted in portable version 2 even
if the product is now identified. Scoped completion corrections remain blocked
until correction can preserve this audit. Organization-admitted or conflicting
references stay comparison-only and cannot release a hold through replacement.
