# Beam design ownership

The Home unfinished-work action uses the shared utility dialog and completion
controls. Each workflow supplies its authorized scope label, progress, resume
and reconnect actions. The organization reference panel owns inbox delivery
status and the manager's collection and publication controls.

Beam uses shared tokens for color, typography and controls. Workflow views choose which facts to show and where their controls sit. The status palette in `src/styles/tokens/status.css` distinguishes a recorded scan verdict, current quantity coverage and work that needs review. Recorded excess rows and their progress markers share one warning fill. The recent ledger and comparison tables use their own surfaces and dividers.

| Role | Source owner |
| --- | --- |
| Direct and combined carton connections | `features/cartons/reference.js` resolves supported sheets, headers and live product identities. `reference-import.js` owns explicit review. `import/mapping/profile-preferences.js` distinguishes read-only reuse across tabs from permission to save a local connection. |
| Reference Data profile depth, RAW pencil and reconnect | `import/mapping/profile-shelf.js` and `ui.js` retain profile and file authority. |
| RAW grid, sheet tabs, selection and anchored connection panel | `app/workbook-grid.js`, `styles/workbook-editor.css`. Selection bounds and safe copy use the inspection table model. Inspection tables stay read-only. |
| Local workbook changes and linked order sources | `app/workbook-editor.js` prepares affected projections for the Returns and carton owners. `import/workbook-edits.js` overlays sparse literal changes at the workbook reader. `import/linked-orders.js` owns validated sheet descriptors and exact joins before session lookup indexing. |
| Latin and Hangul type stacks, screen and print roles | `styles/tokens/typography.css` |
| Touch dimensions and circular control geometry | `styles/tokens/controls.css`, `styles/control-geometry.css` |
| Navigation, inspector hierarchy and overview regions | `styles/header-navigation.css`, `styles/command-bar.css`, `styles/inspection-rail.css`, `styles/inspection-layout.css` |
| Inspector material, readout, Results and scan dock | `components/inspection-console/`: `material.css` and `ledger.css` own surface and row material, `last-scan.css` owns the readout, `results.css` owns the Results card and actions, `mobile-density.css` owns compact layout and `scan-dock.css` owns the anchored input. |
| Read-only RAW spreadsheet page and its local selection/filter state | `components/inspection-console/inspection-table.js`, `inspection-table-model.js`, `inspection-table.css`; the workflow supplies exact scan/action scope and source provenance. |
| Active workspace baseline for shared controls and historical overrides | `styles/workspace-foundation.css`; the file retains its established cascade and is not removable legacy code. |
| Dialog glass and reduced-effects behavior | `styles/frosted-surfaces.css`, `styles/glass.css` |
| Receipt stock, expanded paper dialog and scrolling | `styles/receipt-paper.css`, `components/folder-reel/expanded-paper.css` |
| Returns receipt and quantity views | `features/returns/folder-preview.css`, `receipts.css` and `quantities.css` |
| Managed outbound loose-box recheck, transient warning island and contained progress glyph | `features/cartons/managed-loose-ui.js` and its scoped rules in `workspace.css`. Retained groups use `inspection-view.js`; the recheck view itself does not own inspection state. |
| Outbound cartons, detachable receipts and picking layout | `features/cartons/workspace.css` and `outbound-receipts.css` |
| Product identity, labels and inspection documents | `components/product-identity/view.css`, `components/product-identity/copy.js`, `components/product-labels/view.css`, `components/print/inspection-report.css` |

Geist leads Latin display text, and bundled Pretendard supplies Hangul. Scan input uses Source Code Pro for Latin. The on-screen label sample shows the chosen content and quantity with the print reading stack. Physical labels and their fit probe share the display font and label document weights. The probe waits for fonts and verifies the full content at the selected stock size before opening print.

`platform/scan-dock.js` owns dock observation independent of the camera; `platform/inspection-reading-anchor.js` owns the reading anchor. The shared scan dock measures the scan controls and compact task row. Both rows follow the same visible-viewport inset, reserve space above mobile safe areas, and keep completion from overlapping the scan input. Recent events and comparison tables scroll within their own surfaces where the workflow calls for it. Location mode uses the same readout in Returns, blind Returns, Outbound and Inventory, with the location reference kept separate from the current inspection scope. Outbound Each/FULL remains a workflow control. The Returns and Outbound paper dialogs share a layout and scrolling surface while each workflow owns its rows, output and selected scope.

`styles/layers.css` fixes layer order. The build reads the physical groups in `tools/source-assets.mjs`. Important declarations use reverse layer order. The stylesheet extraction added physical lines for component ownership and measurable dock reservation. The maintenance check retains the independent limits for important declarations, literal hex tokens, width breakpoints, plus informative, type-aware size reporting. Use `node tools/inspect-layout.mjs` for inventory and verify computed styles on the built app in both themes, forced colors and reduced effects.

### Capsule spacing

Capsule layout has three separate levels, all defined in `styles/tokens/controls.css`:

| Level | Spacing | Use |
| --- | --- | --- |
| Content | 6 px between an icon, label and value | Optically center the row; do not add per-child margins to the same gap. |
| Single capsule | 8 / 12 / 16 px inline, 4 / 6 px block | Compact markers, normal controls, and roomy primary actions. Use logical edges. |
| Cluster | 4 px edge, 8 px between siblings, 12 px between rows | Keep painted shell inset and inter-capsule spacing independent. Wrap a group instead of compressing its action targets. |

Use horizontal auto layout that hugs text or fills remaining space only where the UI needs it (search and scan inputs). A last icon, trailing action, or warning owns the trailing edge once; a compact nested cluster uses its own 4 px edge rather than adding a second full label inset. Action capsules use a 44 px minimum where they are primary or touch-facing; circle-only actions center the icon without label padding. Read-only tags and inactive ASN labels stay compact without shrinking their parent hit area. Narrow layouts truncate only secondary text when necessary and retain count, status, scan, and completion controls. Do not change progress colors, outlines, receipt paper, or the Results dialog shape just to unify spacing.

The picking location guide belongs to `components/inspection-console/picking-location.js` and `.css`. It stacks below Last Scanned on phones and aligns alongside its body on desktop. The location lookup remains a read-only projection of the configured location reference.

### Icon-only circular controls

Use a square hit box and the circle radius, with no text inset: the icon is centered by layout, not a text baseline. Use the 44 px circle token for touch actions and 34 px only for established compact desktop controls. The standard icon box is 18 px; preserve existing Beam mark and camera silhouettes. Compact clusters use their own sibling gap. A bare action can remain visually transparent, including on touch; retain keyboard focus feedback and a visible forced-colors fallback. A labeled desktop action uses capsule insets even when its mobile counterpart becomes an icon-only circle. Decorative dots, slider thumbs and status symbols are not button targets.

### Button content and state variants

Use the shared action recipe in `styles/control-geometry.css` for text-only, leading icon, trailing icon or icon-only controls. Text buttons hug their label. Keep a standard 8 px icon-to-text gap, 16 px at a text edge and 12 px at an icon edge. A dense selector uses a 16 px glyph and the 6 px gap. Keep action targets at least 44 px in touch layouts. Icon-only geometry is square without text insets; it does not imply a painted background. A desktop leading-icon button can become a mobile icon-only button while keeping its accessible name (e.g. New work).

Separate content geometry from intent: use the existing solid Beam surface for primary actions, quiet or unfilled for secondary ones, and existing signal colors only for inspection feedback. Hover, pressed, focus and disabled states cannot change target dimensions. A fine pointer gets hover feedback; keyboard focus remains visible, including forced colors. Preserve the user-visible meaning of the control, the reception of scanner input, and paper and progress surfaces.

### Inspection alignment

Keep the existing workflow placement. The shared console uses a 4 px spacing unit, with the same inner rail for ledger titles, product names, and Results actions. On desktop, render decision text (product names, counts and status) at 13 px or larger at the default text scale; identifiers and timestamps can be secondary. Keep the dock, ledger switching and 44 px action targets independent of the grid. Blind counts still show only actual quantities, and carton and location inspections retain their own scopes.

Reference-based inspections share one status capsule: quiet when there are no detected discrepancies, with each affected symbol using the existing signal role. Desktop aligns the capsule with the Beam navigation when browser anchoring is available; phones place it by the scope name. Returns and carton inspections keep completion and document tools outside Results; the shared action material belongs to `inspection-console/material.css`. Blind counts and intake retain their own quantity and evidence semantics.

**Inspection console layout.** `components/inspection-console/layout.css` owns the shared column tracks, gutter and readout inset. A Returns layout binds the store/scope, Last Scanned and Recent Input to those slots; reference-backed returns may keep a split layout on short workstations, where the action dock needs separate clearance. ASN and reference-backed Returns keep quantity and task actions in the shared bottom dock: alongside the scanner on wide desktop, or at the right above it on compact desktop. On phones the identity and workflow controls lead, the full-width readout comes next, then Recent Input; quantity and completion remain in the fixed dock above scan entry. Outbound and Inventory use the same wide column and gutter tokens. This is a placement contract, not a data contract: blind counts, cartons and ASN orders keep their own scopes and controls.

The desktop scan column keeps its natural row heights when the Results list opens, grows, or collapses. At wide desktop sizes Returns, Outbound and Inventory put the live ledger to the right of the scope and Last Scanned; compact views stack them. An active Location guide stays inside the readout track. Selected and exception states use one row surface; timestamps stay secondary and actionable controls reserve independent touch targets. The narrow layout retains its earlier scan dock, ledger tabs, row density and scope dimensions. On desktop, maintain a clear separation between the Returns store/waybill group and Last Scanned.
`styles/layers.css` fixes layer order. The build reads the physical groups in `tools/source-assets.mjs`. The workspace foundation stays first in that workspace group; preserve its layer names while moving only rules with a verified owner and cascade. Important declarations use reverse layer order. The stylesheet extraction added physical lines for component ownership and measurable dock reservation. The maintenance check retains the independent limits for important declarations, literal hex tokens, width breakpoints, plus informative, type-aware size reporting. Use `node tools/inspect-layout.mjs` for inventory and verify computed styles on the built app in both themes, forced colors and reduced effects.

## Token contract for inspection changes

| Role | Canonical value or owner | When to use it |
| --- | --- | --- |
| Decision text | `--inspection-decision-size` · at least 13 CSS px | Live quantities, deltas, comparison status, alert counts and scan guidance. Product identifiers and timestamp metadata are distinct roles and may stay compact. |
| Scan typography | `--font-inspection` for the placeholder; leave the workflow’s existing entry font | The scan dock owns placeholder font and ink, regardless of an inspection workflow's barcode instructions. |
| Control shape and size | `--beam-radius-pill`, `--touch-target-size`, `--beam-radius-panel` | Capsule controls, standard hit areas, and the outer Results shell. Do not use a decorative radius to replace print stock or receipt geometry. |
| Control accent | `--beam-control-accent` and `--beam-control-accent-ink` | Reuse the exact accent pair. Neutral action, high-contrast, and frosted overrides are separate cascade roles, not duplicates of this pair. |
| Scan stacking | `--beam-stack-scan-dock` | Keep the fixed control above content and below native modal dialogs. |

Mobile Last Scanned uses one compact layout in `last-scan.css`: brand and available identifiers first, then product name, then the quantity or warning band. At 360 px and below, identifiers get a separate line; intake does not invent identifiers. Desktop retains each workflow's existing readout.

Last Scanned groups the brand, SKU and barcode directly above the product name in the same identity block. The card label and quantity band remain distinct. Row and scope glyph actions use a quiet hit area without their own glass; the parent paints scope or row status. Preserve visible focus and the mobile hit area independently of the glyph.

The Results title and its helper form one reading group. Collapse and filter remain separate controls. Compact screens omit the redundant helper so the controls and real results keep their space.

### Token migration

The 0.15a starting inventory counted 65 literal `font-size:10px`, 111 at `11px`, and 110 at `12px`; these counts do not tell which elements are used for a decision. The stylesheet also has multiple declarations of the global action role, including theme-specific fallback and scoped cascade overrides. Migrate by rendered role, not by global replacement.

1. Start with the shared console: compare Returns, Outbound, whole/specific Location and blind Returns in both themes. Protect the scan dock, labels and fixed actions. Check narrow reflow with long or localized content.
2. Next audit action tokens by actual state (normal, disabled, selected, forced colors). Consolidate an override only when its replacement preserves the computed pair on all consuming screens. Keep the exact scope of intentionally different inputs.
3. Then migrate reused spacing, corners, elevations and stacking in one component family at a time. Record before/after and retire superseded selectors when safe. A raw number is not a defect by itself, and print keeps its own dimensions.

Results uses the existing Returns reinspection panel for verified organization work. The controller owns the read-only reason and draft controls. `features/returns/connected-completion.js` owns eligibility and the connected save, while the organization settings view shows history and inbox delivery separately.

Returns completion presentation belongs to `features/returns/completion-view.js`; the app and existing controllers still own sign-off, review actions and persistence. Fresh completion feedback belongs to the shared inspection console, and the Returns reinspection controller projects only its draft into the existing console while the saved result remains authoritative.
Recent Input has no number column. A separate vertical scan rail aligns its number controls to the same product rows on desktop and phone.
The five visible entries run oldest to newest, with the latest at the bottom.
Number and product move together; active text is stronger without a row-edge
state stripe. Exception signals still fill the row. Tap a number or use Up/Down
when the rail is focused to review the last 15 entries in the scope. The scan ordinal sits to the left of the product and its timestamp stays to the right (one line on desktop, stacked on phones); the recent list leaves column titles to assistive technology. The readout
shows the selected ordinal and event; when reviewing an older scan it shows that
event’s own quantity. End or a new scan returns to the latest. The existing
header retains icon-only disclosure controls and accessible names; the redundant visible title and rail caption are omitted. Results coverage still excludes surplus
and unverified units, and a blind count has no denominator. Recent Input uses the product UI face for tabular quantities and clock readings; units and dates are secondary.

ASN, outbound carton, and Inventory scope capsules own the single live Results receipt and its product comparison and filters. ASN Returns exposes its completion and share actions in the Recent Input action shelf outside both Results and the foldable recent list; the Returns controller retains command ownership. Other Results actions stay with their existing owners. Hover only previews it; clicking, tapping or pressing Enter opens the interactive receipt. Both use the same optional backdrop. The capsule popup owns the only surface; Results supplies the disclosure, comparison and footer without its standalone paper frame. The Results heading owns the matched/planned count; ASN displays the order identifier there and does not repeat a progress block. Scanned discrepancy rows use one continuous status fill; zero scans keep the row neutral. The Inventory and Outbound capsules sit beside Recent Input. Blind counting keeps its physical-only Results and footer.

Recent Input stays in the console on desktop and phone. Wide Returns displays up to 18 distinct recent entries with the newest at the bottom; the list scrolls internally above the independently fixed scan dock. Compact Returns still displays five rows. It can fold inline without a separate sidebar button. The Returns expand button opens the existing full work history.

Product barcode and SKU copies acknowledge on the originating badge and through a local live region; they never use the global notice strip. Scan dock focus uses a surface cue rather than an outline, retaining the system outline in forced-colors mode.

The Returns-only collection card, count capsule and ephemeral Recent Input-to-card token belong to the Returns box-collection module. The card opens in a focused dialog with its own scan field and the shared scene blur; the live ledger stays in its own track behind it. The token originates only from a visible matching entry and is omitted for reduced motion. Wrong-SKU feedback uses the existing scan-field feedback primitive and a message inside the card.

The selected inspection archive uses the shared read-only comparison and chronology view and Settings modal material, without another paper frame or live controls. The separate cold reader is a small entry surface, not the inspection workspace. Operational totals and scope identity lead; historical times and omissions remain secondary. The per-workflow meaning, such as physical-only Blind counts or Inventory paste import times, comes from the validated archived record.

The inspection dock and launcher share the lower-screen anchor. The launcher modal owns only navigation, transient search state and backdrop. The contextual Returns header, dock and Escape share this owner, including receipt-layer dismissal and scanner focus restoration. The work surface keeps ownership of draft input and stored scan evidence. Its independently positioned, labeled New work action opens the same return-work chooser as the Returns search shortcut without requiring a workflow selection. It is separate from the input capsule and keeps its safe-area padding. The legacy search-screen fallback sits at the upper left. Receipt stock, folder geometry and the vertical carton detachment stay with their existing owners; no second framed search surface or independent scan ledger is introduced.

The Home surface mounts the same launcher controls in the document rather than as a modal. Home owns the Beam wordmark, page backdrop and recent-work list presentation. The digital wordmark tracking and symbol gap come from shared typography tokens; the wordmark is optically sized relative to the unmodified pixel mark. Launcher work labels use Geist at an explicit weight rather than relative bold, with Pretendard for the Korean companion label. Outlined print artwork is separate. The existing command bar continues to own search and receipt state in both placements; work and recovery owners supply resumable records.

The active-work launcher keeps the Home command controls but replaces the Home wordmark with a decorative footer symbol. The launcher owns the completion pair: receipt first, Results second, stacked in narrow viewports. Workflow owners supply the confirmed result and scoped actions. Closing the launcher leaves the completed scope in place.
The standalone master archive uses the same Settings dialog, action capsules,
and read-only inspection view. Its directory and history are archive screens,
not live console actions. Count, hold, and corruption states appear in text;
the scan dock and launcher remain separate. Destructive or durable-output
actions on the mixed form use deliberate Ctrl+Enter or pointer activation
without taking typing and navigation keys from the adjacent filters.


**Managed carton loose-box hold (intermediate candidate).** The ordinary
shortage/excess/unverified status location anchors the single recheck island,
using an inverse neutral panel and restrained red blurred backdrop. Both
themes retain the same pale green lock-outline progress; the darker outline
under it preserves shape contrast. Product names and secondary SKU/barcode
identify the current actual observation. Separation is an explicit guarded
action, not an automatic scanner suffix; invalid scans retain the current
count and use the existing error cue. The success animation begins only after
the workspace verifies persisted reconciliation. Recent Input shows group
headings with quantities and whitespace rather than a duplicate scan-field
capsule, closed labels, connector lines, or row-edge stripes. No additional
success button follows the final verified observation.

The lock island's selected-RAW action is shown only for an admissible local
Outbound or Inventory scope. It includes the candidate file/sheet and keep/separate count;
choosing it begins physical recheck without unlocking. The same lock progress,
product identity, separation confirmation, failed-scan feedback and automatic
verified release apply. Comparison-only candidates do not expose an apply
control.

### Organization archive ownership

`app/organization-drive.js` displays worker delivery state from the scoped
outbox. `app/archive-collection-manager.js` shows received work, review and
publication status on the manager surface. The collection journal owns the
imported public trust settings. The collection service owns provider
admission and the master verification result. The offline reader keeps its
separate local session. The inspection frame module fixes the supported modes
for the release. Local exchange, delivery and host admission enforce that policy
independently of the controls. Signing remains a manager operation.

### Data Entry ownership

The inspection table attaches the scan dock editor in `platform/scan-dock.js`. The dock owns armed, editing, confirming and saving state and scoped drafts. `components/inspection-console/scan-dock.css` owns the outline toggle, centered widening, compact actions and narrow layout. The inspection table model appends editable fields to the read-only projection and the existing grid owns selection, paste, filtering, resizing and keyboard edits. The active profile supplies the grade enum from its original physical grade list and named fields from `import/mapping/profiles.js`. The shared unit patch validator in `domain/scan-history.js` resolves event IDs against a captured scope. Returns work recovery, carton checkpoints and physical record revisions own durable commits. The local scan history workbook owns split sheets. Comparison and archive owners retain their existing evidence contracts.
