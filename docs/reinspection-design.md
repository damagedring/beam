# Inspection corrections: implementation handoff

Status: design only; no application behavior, storage schema, or release change.
Source baseline: `64c5d068db48144a162144fd8147302179564154`. Rebase any
implementation onto the accepted release candidate; re-audit storage owners if
they have changed. This proposal uses the Exitbind Design Pack
Product Evolution reference: retain working controls, trace the owner of a
repeated symptom, and require a preservation check beside each behavioral fix.

## Existing behavior

| Flow | Observed in source | Needed |
| --- | --- | --- |
| ASN Returns | `features/returns/discrepancy-review.js` opens a guarded confirmation scoped by work + ASN + saved completion time, then starts empty work with the same store and ASN. Organization mode intentionally has no permission to reopen. | Default to a seeded correction, plus an explicit empty recount. Preserve saved work and existing authority. |
| Blind physical Returns | `features/returns/physical-count.js` clears `finishedAt` on the same record. `work-folder-sources.js` filters for finished records. | Keep the original completed and visible; continue into a linked correction. |
| Outbound and Inventory | `features/cartons/completion-controller.js`, `model.js` and `platform/inspection-completions.js` treat a saved scope as immutable. A new workbook run advances the global pointer and retires unrelated drafts. | A new attempt for the selected order/carton/Location only. Never route this action through New Run or Reset. |
| B2C Intake | `features/returns/intake-model.js` records proof that a parcel's products were received; it is not a count sign-off. It drives receipt stamps. | Leave intake events and stamp behavior alone. Correct intake via a separate, explicitly defined action if needed. |

This is not a file extension change. The observed locks protect current local
persistence and historical evidence.

## Operator contract

- Put **재검수 시작 / Start reinspection** beside the completion action, not under
  a settings menu. Reuse Beam's existing app confirmation and scanner Enter
  guard. Do not add a second destructive affordance or an outline-only state.
- Name the exact ASN, waybill, order/carton, or Location in the dialog. Default
  **이전 스캔 이어서 수정 / Edit previous scans**. Secondary selection
  **처음부터 다시 세기 / Recount from zero** affects the new draft only, never the
  saved count. Cancel has no side effect. Preserve keyboard and mobile access.
- Show that a correction is in progress and which completion it is based on.
  Keep the original printable and available in history. Do not activate input
  until durable creation and reread succeed. If required source evidence is
  incomplete, explain that the original cannot seed a correction; never infer
  an old FULL quantity from a current SKU master. A fresh recount remains an
  explicit choice when the exact scope and predecessor can still be verified.
- Keep org-mode authority at least as strict as ASN Returns: deny creation at
  the persistence/controller boundary as well as hiding the control until an
  authorized correction and provider policy exist. Do not send external
  deliveries or automatically regenerate already-shared historical PDFs.

## Durable model

1. Keep an immutable completion, latest effective completion pointer, and
   optional active draft pointer per logical scope. Version the storage and
   validate a predecessor completion revision under the same transaction that
   creates a new attempt. Bind scope to workspace, workflow, reference, run
   generation, group and exact box (including no-box); ASN Returns also needs
   work/receipt membership. Reopening a second screen either resumes the same
   durable draft or reports a stale view, never creates a competing correction.
2. Retain original physical observation IDs, timestamps, order, captured FULL
   quantity, lot/expiry and grade/ASN attribution, plus source attempt and
   action-evidence references when present. Store draft edits separately or
   materialize a checked projection; no fresh observation is created by
   seeding. Removals affect only the draft projection. Newly scanned
   observations get new identities. Original comparison interpretation,
   timestamps, archive and action pages remain immutable. Do not silently
   switch to a newly loaded RAW baseline.
3. Outbound's checkpoint admission and Finish must agree on attempt identity as
   well as run generation, compare the checkpoint revision in the existing
   same-origin per-carton lock, and reject stale pre-upgrade writers. Retain
   exact action-page ownership and original completion receipt. Inventory
   checkpoint writes and Finish must validate the same identity and enforce the
   Location whole-vs-carton rule even for a zero-scan draft.
4. ASN Returns must seed only the selected ASN's effective physical observation
   chain; preserve physical origin even if a scan was assigned to a different
   ASN. Do not include another ASN's effective units merely because it shares
   the original work. Verify existing alias/allocation behavior for split and
   combined quantities and keep other ASNs and unrelated tabs unchanged.
   Blind physical must give attempts distinct storage identities while keeping
   their single logical waybill lookup, grade corrections and original
   finished snapshot. History should display and open both revisions.
5. Opening a draft does not replace original completed totals. Finalizing
   atomically stores a new immutable completion and updates the effective
   pointer once. Resolve related attempts before aggregate quantity/occupancy
   calculations: active work and superseded evidence remain inspectable, but
   totals, XLSX, PDF, and work-folder review select one published revision per
   lineage. Provide an explicit original-revision history export if requested.
   Keep old retention behavior or explicitly migrate it; an expired/missing
   predecessor is not authority to accept an old client write.
6. The existing carton history parser expects seven-element keys and
   `listSummaries` is keyed to the base run. If using unique physical keys
   backed by an attempt ID, preserve a path to both history and
   active summaries; treating an attempt as a new global run without a logical
   scope overlay would lose history/coverage. Older builds must fail closed
   when they cannot honor the pointer.

## Minimum verification before a preview can be labeled implemented

- Desktop + mobile synthetic workflow per inspection type: finish A, confirm
  correction seeded from A, edit only one observation, reload and resume,
  finish B. A still opens with original completion time and evidence; B has
  exactly the expected effective quantities. Finish an unrelated B2B ASN,
  sibling carton and Location before A and ensure reopening A changes none.
- Recount is explicit and initially zero, survives reload as one draft, and
  does not erase A. Cancel, dismiss by keyboard, and scanner Enter do not
  create/edit work. No ordinary intake or org behavior regresses.
- Unchanged seed preserves FULL quantity and interpretation after a changed
  product master, leading zeros, grade splits, unknown SKU and scan provenance;
  check corrupted/missing action pages, partial legacy evidence and quota.
- Two tabs racing to create, save, or finish cannot publish twice. A stale
  completion view cannot edit the latest draft, and an older writer cannot
  overwrite archived evidence. Test reload between creation and first scan,
  zero-scan method reservation, and whole-Location vs carton contention.
- Before correction completion, current reports still count A only. After
  completion, current Results/Work-folder XLSX/work PDF count B only, history
  still opens A, and provider deliveries are unchanged. Pay special attention
  to physical-origin scans previously reassigned to another ASN.

## Proposed IndexedDB paths and retry semantics

These are new keys, not a rekey of existing completions. Encode keys using the
repository's canonical JSON array scheme (including JSON null for the
unboxed scope, never a display label). For Outbound/Inventory:

- Keep `["inspection-run", workspace, workflow, reference]` as the existing
  generation fence. Add a per-scope pointer
  `["inspection-lineage", workspace, workflow, reference, baseRun, group, box]`.
  Value: schema, exact generation, CAS revision, latest completed record key
  + revision, and optional active draft attempt ID + predecessor key/revision.
  Bootstrap lazily from the existing active run's completed record and summary,
  only after normal decode/reference/retention checks. Absence is not a reason
  to initialize when the completion or migration state is unreadable.
- Keep the existing seven-element completion/summary shapes, using a separately
  minted storage-attempt ID in the run slot for a correction's physical
  immutable keys. Use a typed namespace or persisted registration so the ID
  cannot be mistaken for a real run. Store the base run and predecessor
  identity in the correction's versioned metadata. Add a draft scope key
  including that attempt ID; every draft read/write/clean must resolve the
  base-run pointer first, then verify the exact active attempt. Record-key
  readers for historical views bypass the effective pointer intentionally
  but still validate workspace, immutable revision and retention.
- Current workbench views read the base-run summaries and scope lineage
  pointers consistently, replacing each original summary with the latest
  effective completion only; active-draft progress is separate. Whole-Location
  versus carton exclusion reads sibling pointers and reservations in the same
  transaction, including zero-scan drafts. Do not require full record/action
  page hydration to draw group summaries.
- Open captures the source record key+revision and current pointer revision.
  In one transaction reread and validate generation, completion and pointer;
  create active attempt and seed draft, or route to the unchanged active
  attempt when a prior click already did this. Never allow a second click to
  convert a seeded draft to an empty recount. On quota/blocked open, retain the
  previous view, reload the authoritative persisted state, and offer Retry.
  A genuine revision conflict requires a fresh operator review, not silent
  resubmission. After Finish, duplicate retries with the same attempt ID may
  report the already-saved result; they must not write or deliver again.
- For ASN Returns, persist a source/work/ASN lineage and CAS in the Returns
  recovery owner rather than hanging that authority off an in-memory tab.
  Preserve existing checkpoint, split and work-folder memberships. For Blind
  Physical, retain the existing waybill record as the historical original;
  introduce attempt-specific records and a waybill lookup pointer in that
  store. Never call the old `physicalReopen` handler's in-place save. Both
  **재검수 시작** entry points open/resume the correction action; opening a
  completed history entry itself still shows a read-only snapshot. The button
  becomes **재검수 이어서 / Resume correction** when an active draft exists.
- Product exports must ask the domain for its canonical effective snapshot,
  not union all history records or all work tabs by default. Returns' work
  folder may still show all evidence but must fail closed on overlapping
  selected snapshots rather than merging revisions. Until the lineage is
  complete end to end, ship no new action that edits, clears, or silently
  replaces a completion.

### Local recovery access-boundary slice

The local candidate's Returns recovery database upgrades in place from version
1 to 2; retained draft keys and bytes do not move. Existing browser tabs must
close their version 1 database connection before the upgrade, and an old client
cannot reopen the upgraded database. A static-asset rollback alone does not
restore the old writer; do not ship this schema fence to a public channel ahead
of the correction workflow and rollback plan.

A checkpoint produced by the correction transaction carries its lineage key
and exact revision outside the JSON payload. Generic recovery reads validate
that companion revision atomically; generic replacement and discard cannot
mutate a linked checkpoint. The separate claim/review/export paths are not
wired yet: the existing app shows a preservation notice and will not restore
the linked draft as ordinary mutable work or include it in local inspection
record export. This is a containment stage, not operator support.

### Local ASN vertical slice

The modal operates on a scoped draft instead of the normal scanner state.
It seeds the saved scans, or accepts an explicit zero-based recount. A
filtered barcoded input and Undo only update the draft, after exact revision
checks. The ASN used by the regular inspector, reports and the work folder
stays on the original completion until Finish. Finish stores the new seal,
observations and canonical recovery checkpoint atomically, then reopens that
checkpoint as the same work rather than calling the old New Work path.
Earlier attempts remain in the lineage with their original seal and scan
history. The modal lists their timestamps, totals and up to 12 latest scans.

Version-one legacy seals, pending scan commitments and connected provider
work are outside this local slice. One active correction per checkpoint is
supported; unrelated work can autosave without changing the protected ASN.
This establishes local behavior only, not cross-device synchronization or a
portable work-file history contract. Blind, Outbound and Inventory semantics
are specified above but are not implemented by the ASN route.
