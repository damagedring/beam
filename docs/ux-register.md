# Beam UX register

Use these stable IDs when reviewing changes to observable behavior. Check the affected workflow in the built app.

## Reference data, search and input

| ID | Observable behavior |
| --- | --- |
| UX-01 | The default build processes workbooks, searches and scans locally, and optional export starts with an explicit action. |
| UX-02 | A saved profile reconnects workbook columns by header name when the columns move. Select a JSON profile and a RAW workbook together from the device or configured Google Picker. Beam asks for confirmation in the app for single or paired profile imports, then uses the confirmed profile for workbook mapping and saves it after the combined workbook mapping is applied. Declining or failing profile confirmation skips the workbook. Reference Data lists the current profile and RAW as separate file/source pairs, without treating Drive authorization as an import. A successful reference connection shows one concise message; per-source row totals remain in Reference Data and exceptions still get a warning. |
| UX-03 | A new workbook schema preserves earlier profiles, and a cancelled or superseded import leaves the current data and profile intact. |
| UX-04 | Replacing or appending reference data preserves existing inspection work, and reference verification preserves open dialogs, drafts and input focus. |
| UX-05 | B2B search uses store names, B2C uses customer names, and tracking lookup keeps leading zeros and leaves ambiguous matches available for selection. |
| UX-06 | Enter advances from search through selection to inspection one step at a time, with held keys and IME composition leaving that sequence intact. |
| UX-07 | Arrow keys, Tab and Escape follow the active view while editable controls and native scroll areas retain their usual behavior. Settings presents one pane divided by section separators, and the scan sound preference is available there. |
| UX-08 | The active inspection accepts a scanner burst once even after focus moves, while ordinary typing and input in editors or dialogs stay with their controls. Mobile Outbound places the scan controls above progress and export actions. Opening the camera positions the inline viewfinder near the top once. Recent inputs start collapsed and open if a case quantity needs entry. Unreadable or symbol-only unrecognized input briefly marks the field without shifting the page. Off-plan product codes and inner-carton scan commands retain their existing treatment. |

## Inspection records and recovery

| ID | Observable behavior |
| --- | --- |
| UX-09 | The first excess scan stays on the selected order even if another order has room. Earlier scans keep their accepted verdicts; a nonblocking notice asks workers to separate all counted units of the SKU. |
| UX-10 | Unknown input has its own verdict and leaves expected-quantity coverage unchanged. A Returns or Outbound row with a blank piece barcode uses a unique SKU-to-barcode mapping from the connected product catalog; explicit codes are kept and case barcodes are not inferred. A separate Brand value supplies the badge; when it is blank, a matching unambiguous catalog SKU/barcode may supply it instead. |
| UX-11 | Progress reflects the active scope, and extra units of one SKU leave another SKU’s shortage unchanged. Outbound highlights only the excess segment of the existing quantity readout in red. Its top warning lists unresolved excess by SKU for the selected carton and updates on undo instead of timing out. FULL accepts a uniquely matched product barcode or SKU in the selected carton using its verified case plan or the unambiguous SKU catalog pack size, even on a planned Each line. Unresolved or outer-carton IDs do not count. The scan area shows the units of the latest FULL scan. If a recognized product has no verified case size, Recent inputs asks for the quantity before counting it. The quantity of a recorded FULL scan is editable in Recent inputs while the inspection is open; changing it updates totals without changing the scan's timestamp, other scan quantities, or future defaults. In Each mode, the exact scan values `[` and `]` open and close a numbered inner box. Only a closed group with a recorded item counts as one box, plus one box for each recorded FULL scan; loose Each scans do not add boxes. |
| UX-12 | Reassignment offers only eligible orders, and reassignment and undo update totals while preserving the identity and order of surviving entries. |
| UX-13 | Switching order tabs changes the selected view and preserves the scan records belonging to each order. |
| UX-14 | Accepted, excess and unknown scans have their respective sounds, and scans still record when audio is unavailable. Mobile camera scanning runs inline in the active inspection, defaults to the rear camera, and offers a front/rear switch in the camera window. It uses the same scan sounds and only shows the confirmation crosshair and “Scan recorded” after an input is recorded. A stationary barcode does not repeatedly count. |
| UX-15 | Returns resumes local work by its saved ASN baseline, including without the old RAW. Latest quantities apply to the same verified ASN; a conflicting order or merchandise identity is not reassigned. Explicit work-only files and legacy local drafts retain exact-reference checks. A newer local draft takes precedence over a stale tab’s write. |
| UX-16 | Returns restores valid drafts and compatible saved work and keeps the active session usable if browser storage fails. |
| UX-17 | Outbound and Inventory keep separate work when switching workflows within a tab, and completed carton inspections can be reopened after reconnecting the exact same workbook and interpretation for the active local run. An unfinished outbound carton resumes from the browser’s saved picking data without reimporting the workbook. When a refreshed export has the same unambiguous order and carton, its new planned quantities appear while recorded scan counts, identifiers, timestamps and grouping remain. |

## Workflow and presentation

| ID | Observable behavior |
| --- | --- |
| UX-18 | Outbound search keeps orders, cartons, DAS groups and mapped destinations distinct and leaves ambiguous carton matches for selection. The first screen has two visually connected controls for Single order / DAS and the query, followed by the folder reel. Selecting the centered store folder opens a paper preview with the same dialog shell, paging gestures and return behavior as Returns. The Outbound sheet includes detachable carton slips; closing it returns to the same folder and receipt. A unique carton label can still open inspection directly. |
| UX-19 | An outbound inspection shows only the selected carton and preserves its counts across navigation. Completion never locks another carton. If an independently connected order workbook or the same workbook supplies Order ID, SKU and Ordered Units in Outbound Order Lines, a short picked quantity across all cartons for an ordered SKU is shown separately as incomplete picking data. Picking results alone do not imply order demand. The independently connected reference remains available when a picking-only workbook is refreshed in the same session. Entering Outbound without connected reference data briefly shows one message in the top notice strip, without persistent empty-state copy. Separate outbound workbook connections are under Reference Data, not on the search screen. |
| UX-20 | Inventory counts by Location or by carton, with the alternate scope view-only while the first method has in-tab scans or retained saved completions in this run. |
| UX-21 | Unscanned-label previews and print batches use displayed product names in 가나다 / A–Z order (unnamed products last). Printing keeps the corresponding remaining copy counts and mapped barcodes. |
| UX-22 | Known brands appear in the badge, and the displayed name drops only a delimited leading prefix that matches the mapped brand. |
| UX-23 | Label previews page by keyboard or touch, return focus on close and block printing if the work scope has changed. |
| UX-24 | In mobile Returns, Outbound and Inventory folder reels, a vertical swipe on the folder advances or reverses its receipt; a horizontal swipe cycles folders. The active receipt stays associated with its folder, and duplicate footer arrows are hidden. A cancelled swipe keeps the current selection, and scrolling outside the folder or inside an expanded receipt stays native. Desktop wheel, keys and buttons keep their existing behavior. Expanded receipts page within the active result folder by horizontal swipe, buttons or arrow keys, while the contents scroll vertically. Actionable carton stubs are shown only for outbound orders that have carton labels. |
| UX-25 | Long store names and receipts remain readable, with scrolling and pagination inside the receipt where applicable. |
| UX-26 | On a phone, opening a workflow leaves the software keyboard closed until the user taps an editable field. |
| UX-27 | The mobile quantity sheet opens safely with or without data and returns focus on close, and the F2 preview closes on release, Escape or blur. |
| UX-28 | Switching between light and dark themes preserves inspection work, information hierarchy and visible status distinctions. |
| UX-29 | Keyboard focus stays identifiable and Korean and English text stays readable with forced colors and reduced motion or transparency. |
| UX-30 | Home opens the enabled workflows, and visiting Settings or Help leaves inspection work intact. Home shows the Beam symbol in place of the work sidebar toggle, and the sidebar is available only outside Home. |
| UX-35 | Outbound defaults to Single order; linked assignments appear together in DAS without merging inspection scopes. |
| UX-36 | Outbound defaults to showing eligible mapped picking locations without changing Returns settings. |
| UX-37 | Returns links a unique exact original waybill without conflicting evidence, or one order with matching phone and customer name that covers each returned item and quantity. Two qualifying baskets or an unresolved competing order stay reviewable. Linked partial returns show returned EA out of shipped EA on the receipt and inspection. An explicit unlink stays in effect with the loaded data. |
| UX-40 | Outbound shows the source case size beside its scan modes. When a uniquely identified product has no verified case size, the operator can enter the quantity for that scan. A correction in Recent inputs changes that recorded FULL event and recalculates progress. Other events keep their quantities and timestamps. |
| UX-38 | The separate landing page opens directly on a viewport-height stage and moves through fictional field records with native scrolling and opens the existing workspace without loading, importing, or recording inspection data. |
| UX-39 | The Returns report preview and copied text separate consecutive entries with one line break, without blank spacer lines. |
| UX-41 | B2C Returns defaults to ASN lookup and also offers local Intake log. A unique return waybill opens an intake; only expected product barcodes count, at one EA per scan. Map the optional Intake item type column on Return ASN and/or SKU Master with PRODUCT / PACKAGING or 상품 / 포장재. Explicit ASN types take priority; blanks use the unambiguous SKU master. Unknown classifications require review; packaging never counts. Reaching expected product units saves the intake and prompts for the next waybill. Scan history is searchable by waybill or ASN and shows device timestamps to the second. Records are local for 30 days and do not update WMS or an existing inspection. |
| UX-48 | Returns shows the B2B/B2C selector and the query field side by side; the magnifier sits inside the query field. The channel selector remains available during B2C intake without showing the ASN query field. |
| UX-42 | Unsaved changes expose the Save changes action inside the work sidebar, not in the header. Saving clears the action and keeps the active inspection usable. |
| UX-43 | In the configured Google Drive preview, enable auto-sync directly from Reference Data. Filename and folder selection are optional; authorization starts auto-sync without uploading old work. Newly completed inspections use one history file in that destination; Sync now can retry pending records and Auto-sync can be switched off without changing local records. In the separately configured hosted My Drive build, closing the Google consent tab after authorization does not stop sync in the open Beam tab. |
| UX-44 | In an explicitly configured OneDrive sync build, confirm the named account and folder before a new completed inspection can be added to the same history file. Auto-sync can be turned off without closing the connection; Sync now sends pending completions. Disconnecting does not alter local inspections. |
| UX-45 | Configured cloud providers appear in Reference Data, separately from the browser-local workbook importer. The provider row shows only the most recent confirmed sync in the current connection, including local date and seconds. The line stays hidden until a write is confirmed. Checking an existing file does not change its time. |
| UX-46 | The organization build adds a separate Settings entry. Verified users can create an organization, add site and brand scopes, invite within their role and open assigned workers' Drive folder links. A worker explicitly chooses an assignment before new completion summaries are sent to Beam; personal mode remains local by default. |
| UX-47 | Native Beam dialogs show a frosted panel over a softly blurred backdrop in both themes. Reduced transparency keeps foreground controls and removes backdrop blur. |

## Print and performance

| ID | Observable behavior |
| --- | --- |
| UX-31 | Inspection printouts encode the supported internal order ID in Code 128 and show the external ID, work and quantities separately. Return PDFs show the same distinct return tracking numbers as the inspection screen, separate from the internal barcode. When any return quantity differs, the PDF lists only differing products in product-name order, with whole-order totals and progress unchanged. Printed inspection dates use a Sunday-first calendar; the item list spans the page. |
| UX-32 | The outbound shipment summary prints the selected order-level fields and carton details separately from the carton comparison. |
| UX-33 | Label print layouts use millimetres, swap dimensions in landscape and keep A4 available. |
| UX-34 | A long scan session stays responsive and preserves input counts and order. |

### Outbound verification signals

Picking profiles can optionally map `Verification Unit`, `Units per Case` and `Case Barcode`. The carton header shows the declared unit, not a claim about what was physically checked. An omitted or inconsistent unit stays unspecified. Each mode counts one unit per product scan and supports grouping with `[` and `]`. FULL accepts a uniquely matched product barcode, SKU or mapped case barcode in the selected carton. It uses the verified picking plan or an unambiguous catalog pack size when applicable. If a recognized product has no verified quantity, the operator supplies it for that scan. Switching cartons resets to Each. Existing profiles remain valid.

Grouped piece verification records are scoped to one outbound carton and use only surviving, accepted scans on explicitly each-verified lines. Returning to an already seen SKU is observable; physical grouping, effort and causes of shipment errors are not proven by scan order. These signals are not scores and are not sent or used for worker evaluation.

Completed Outbound cartons and Inventory scopes save the selected scope in the active local run. Reconnect the exact workbook and its mapped interpretation to reopen it. The order total and carton markers include saved sibling completions, while details load only for the opened scope. A saved carton contributes once even when a different tab still holds its unfinished scans. In Inventory, finishing saves the Location counting method with the scope in one write. If older records contain both methods, the Location opens read-only with a conflict message and keeps the original records. Failed completion writes retain the current scans. Unfinished Outbound work can resume from a saved carton checkpoint without the original workbook. A compatible picking refresh updates planned quantities while preserving captured scans and their grouping. Unfinished Inventory work remains in the current tab.

### Local completion retention

Outbound carton and Inventory completion records stay in the current browser for up to 30 days. Reads omit expired entries. Beam prunes them periodically when opened or returned to the foreground. Settings → Saved inspection completions clears this browser's saved Outbound and Inventory records, run pointers, and derived summaries after confirmation. It does not clear Returns recovery drafts, saved profiles, downloaded files, or scans already open in the current tab. It does not change the warehouse system.

### Workspace navigation

The header symbol opens Home. In an inspection, the adjacent work label with a chevron returns to that work’s search without clearing the query or saved scans. On search it is a label, not a button. Work names are English with a Korean subtitle in Korean mode. The work sidebar is opened from Settings → Work list.

Location, theme and Settings keep independent 44 px circular controls. The Location eye and fill convey on/off together; theme shows the available light/dark action.
