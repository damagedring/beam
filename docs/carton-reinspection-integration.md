# Outbound / Inventory correction storage

This is a local-browser correction path for completed Inventory scopes and
completed Outbound cartons. It changes neither organization/provider
permissions nor file formats.

In one IndexedDB transaction the kernel validates the active run, selected
immutable completion, exact predecessor and any existing draft. Concurrent
opens resume one draft; concurrent saves use a revision compare-and-swap.
Whole locations and cartons use different keys; another carton never inherits
the selected carton's scans. Missing, unsupported and expired source records
cannot seed a draft. Seed preserves event identity, time, order and explicit
FULL quantity. An existing seed cannot be turned into an empty recount by
another tab.

Finish accepts only the current attempt and draft revision, obtains the
projection from a synchronous domain callback against the archived baseline,
and rejects changes to planned quantities, matching rules or scope. It
writes a new result, links the immutable predecessor, advances the local
effective head and removes the draft in one transaction. Repeat Finish for the
same current completed attempt returns the same result without a second write.
For Outbound, missing, partial or capped source action evidence fails closed;
its exact prior actions must survive in order and remain a prefix of the
validated new action evidence. No provider delivery is built from it.

## Scope, history and effective output

The completion store resolves the correction head for a scope's current
details and summaries. Original records and revised records both open in
archived history; the local JSON export consumes only effective revisions
per scope. Completion DB version 3 prevents a v2 client from opening the
new database. Clear and New Run refuse live correction reservations so
those operations cannot retire a zero-scan or uncommitted correction.
Original and corrected results follow the existing completion retention.
A workbook cannot replace its native inspection workspace while a
correction is open.

## Native Inventory

Local Inventory Results exposes Start reinspection and Resume reinspection.
The default confirmation continues the selected count and the explicit
alternative starts at zero. Scanner Enter cannot accept either choice.
The editable projection is scoped to that Location or carton, uses a separate
debounced CAS checkpoint, and is never an ordinary checkpoint or new run.
A saved original remains the published count until Finish. The active draft
cannot be printed as completed. The report button rechecks the effective
revision after fonts settle; printing of an already-saved carton scope
requires this button. No correction provider delivery is emitted.

## Native Outbound

A native local Outbound carton offers the same seeded Start and Resume.
Action pages are re-read and verified before the draft opens. A recorded
FULL quantity can be promoted to a fixed override in the correction only
after the original action evidence proves that quantity. Checkpoints keep
only actions added in this correction rather than duplicating the original
prefix. Finish atomically assembles and validates the old prefix plus new
actions before publishing the new effective result; old action pages and
physical observation IDs do not change. Empty recount is not available for
Outbound. Missing or partial evidence and configured provider delivery
routes do not allow the operation.
