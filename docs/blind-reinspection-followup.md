# Blind Returns reinspection foundation (not enabled)

The physical-count store has one logical case per workspace and normalized
waybill. The first completed record is preserved at its original key. A sparse,
validated pointer tracks the effective completion and at most one correction
draft. Each new attempt has an independent physical storage identity. Its
optimistic revision is checked in the same transaction that publishes the next
immutable completion and enrolls any existing organization outbox event.
Current lists resolve only the effective completion; the original completion
does not move while a correction is active.

The completion database version fence prevents a prior checkout from bypassing
this logic with its old in-place reopen writer. An old connection can block the
upgrade until closed; after upgrade an old checkout cannot downgrade the
database by reloading assets. Keep this change out of any public or shared
preview until release compatibility is accepted. Drafts and finalized attempts
are only exercised through the store APIs here; no new UI entry point is wired.

## What blocks end-to-end release

Saved return work folders currently preserve a snapshot on selection. A Blind
record enters the picker through `readFinishedCounts`, but its selected
`observations` and review decisions are copied into the folder.
`folderParts()` reads the live projection only for a B2B work-link;
`refresh()` returns unchanged for a saved folder without links; and
`selectedTotals()` consumes the stored observations for XLSX/PDF. Blind work
has no such link. It would silently export the original quantity after a
new correction, even if the picker correctly showed only the latest result.
Historical snapshots still need to be openable, but cannot be presented as
the current result without checking their lineage.

Before enabling the action, resolve the same canonical Blind batch identity in
already-filed folders, record the exact effective attempt, and require review of
affected decisions when evidence changes. Check at the final Print/XLSX boundary,
not only when the review screen opens. Never merge predecessor and successor
observations or silently copy manual decisions across changed grade allocations.
Verify old folders, new folders, imported snapshots, original record history,
two-tab completion races, and organization delivery order in the real UI.

## Isolated follow-on

The follow-on reads the selected Blind batches through the effective reader at
review and final export. It does not rewrite the filed original. Current
reports replace each linked batch's observations as a group. Existing manual
decisions survive only on unchanged observation facts; changed rows use the
completed correction's grade, and any still-unresolved corrected row must be
fixed in the Blind inspection instead of overwriting the filed snapshot.
An affected inner-carton link blocks export rather than reinterpreting it.

The local UI now starts or resumes a seeded correction from a completed case.
A prior completion opens read-only; focus lands on Results rather than the
Start button so a scanner's trailing Enter cannot start work. An explicit zero recount uses the existing scanner-safe confirmation; cancelling changes nothing, and an existing active draft is never reset.
This is local candidate work, not a published or backwards-compatible release.
