# Reinspection: product and data contracts

Reinspection corrects a saved count without turning an old completion into a mutable draft. See the [workflow register](ux-register.md) and [architecture](architecture.md) for the current interaction and storage contracts.

## Workflow scope

- **ASN Returns:** Start or resume the correction within the current ASN console. Resume uses the selected ASN’s saved inspection evidence. If a recovered baseline cannot be verified, keep the saved inspection read-only rather than substituting a different reference.
- **Blind Returns:** Use the selected waybill or blind-work scope. Without reference data there is no expected total or match state.
- **Outbound and Inventory:** Correct only the selected carton or location scope. Never use New Run or reset unrelated work to start a correction.
- **B2C Intake:** Intake events record receipt activity and are not count sign-off; a reinspection does not reinterpret intake evidence.

Related contracts: [Outbound and Inventory correction storage](carton-reinspection-integration.md) and [archive compatibility](inspection-archive.md).

## Preservation and authority

- Keep saved completions available while editing a separate draft. Do not activate a count correction until the scoped draft is saved and can be reread.
- Retain original scan order, timestamps, product identity, original quantities and source references; a correction must not silently reinterpret old scans with a new reference.
- The active correction cannot enter finished totals or exports. A newly completed revision becomes effective within the selected scope, while prior evidence stays available within the supported retention window.
- Recheck current scope and authority after confirmations; scanner input must not accept confirmation on behalf of an operator. Organization or provider permissions are separate from local UI visibility.
- Validate stale and concurrent revisions at the persistence boundary. Failed recovery stays distinct from an empty count.

For a browser storage upgrade, close any tabs using an earlier schema before loading the new build. Reverting frontend files alone does not downgrade an already-upgraded browser database.
