# Beam design ownership

Beam uses shared tokens for color, typography and controls. Workflow views choose which facts to show and where their controls sit. The status palette in `src/styles/tokens/status.css` distinguishes a recorded scan verdict, current quantity coverage and work that needs review. Recorded excess rows and their progress markers share one warning fill. The recent ledger and comparison tables use their own surfaces and dividers.

| Role | Source owner |
| --- | --- |
| Latin and Hangul type stacks, screen and print roles | `styles/tokens/typography.css` |
| Touch dimensions and circular control geometry | `styles/tokens/controls.css`, `styles/control-geometry.css` |
| Navigation, inspector hierarchy and overview regions | `styles/header-navigation.css`, `styles/inspection-rail.css`, `styles/inspection-layout.css` |
| Inspector material, readout, Results and scan dock | `components/inspection-console/`: `material.css` and `ledger.css` own surface and row material, `last-scan.css` owns the readout, `results.css` owns the Results card and actions, `mobile-density.css` owns compact layout and `scan-dock.css` owns the anchored input. |
| Active workspace baseline for shared controls and historical overrides | `styles/workspace-foundation.css`; the file retains its established cascade and is not removable legacy code. |
| Dialog glass and reduced-effects behavior | `styles/frosted-surfaces.css`, `styles/glass.css` |
| Receipt stock, expanded paper dialog and scrolling | `styles/receipt-paper.css`, `components/folder-reel/expanded-paper.css` |
| Returns receipt and quantity views | `features/returns/folder-preview.css`, `receipts.css` and `quantities.css` |
| Outbound cartons, detachable receipts and picking layout | `features/cartons/workspace.css` and `outbound-receipts.css` |
| Product identity, labels and inspection documents | `components/product-identity/view.css`, `components/product-identity/copy.js`, `components/product-labels/view.css`, `components/print/inspection-report.css` |

Geist leads Latin display text, and bundled Pretendard supplies Hangul. Scan input uses Source Code Pro for Latin. The on-screen label sample shows the chosen content and quantity with the print reading stack. Physical labels and their fit probe share the display font and label document weights. The probe waits for fonts and verifies the full content at the selected stock size before opening print.

`platform/scan-dock.js` owns dock observation independent of the camera; `platform/inspection-reading-anchor.js` owns the reading anchor. The shared scan dock reserves its observed height in the active inspection, including safe area and the emulated viewport inset when the scan field has focus. Recent events and comparison tables scroll within their own surfaces where the workflow calls for it. Location mode uses the same readout in Returns, blind Returns, Outbound and Inventory, with the location reference kept separate from the current inspection scope. Outbound Each/FULL remains a workflow control. The Returns and Outbound paper dialogs share a layout and scrolling surface while each workflow owns its rows, output and selected scope.

`styles/layers.css` fixes layer order. The build reads the physical groups in `tools/source-assets.mjs`. Important declarations use reverse layer order. The stylesheet extraction added physical lines for component ownership and measurable dock reservation. The maintenance check retains the independent limits for important declarations, literal hex tokens, width breakpoints, plus informative, type-aware size reporting. Use `node tools/inspect-layout.mjs` for inventory and verify computed styles on the built app in both themes, forced colors and reduced effects.

### Capsule spacing

Use the compact, standard or roomy pill inset from `styles/tokens/controls.css` on both ends of a text-bearing capsule. Keep spacing between children independent from the outer inset. The first and last visible items own their edge spacing: a trailing icon or warning stays inside the same inset instead of stacking two pads or sitting on the curve. Let text-bearing pills fit their content; in narrow layouts control wrapping or truncation explicitly while keeping required quantities and actions visible. Preserve circular icon-only targets, standard touch targets and the underlying progress/status colors.

The picking location guide belongs to `components/inspection-console/picking-location.js` and `.css`. It stacks below Last Scanned on phones and aligns alongside its body on desktop. The location lookup remains a read-only projection of the configured location reference.

### Inspection alignment

Keep the existing workflow placement. The shared console uses a 4 px spacing unit, with the same inner rail for ledger titles, product names, and Results actions. On desktop, render decision text (product names, counts and status) at 13 px or larger at the default text scale; identifiers and timestamps can be secondary. Keep the dock, ledger switching and 44 px action targets independent of the grid. Blind counts still show only actual quantities, and carton and location inspections retain their own scopes.

The desktop scan column keeps its natural row heights when the Results list opens, grows, or collapses. At wide desktop sizes Returns keeps its live ledger beside Last Scanned; compact views stack them. An active Location guide stays inside the readout track. Selected and exception states use one row surface; timestamps stay secondary and actionable controls reserve independent touch targets. The narrow layout retains its earlier scan dock, ledger tabs, row density and scope dimensions. On desktop, maintain a clear separation between the Returns store/waybill group and Last Scanned.
`styles/layers.css` fixes layer order. The build reads the physical groups in `tools/source-assets.mjs`. The workspace foundation stays first in that workspace group; preserve its layer names while moving only rules with a verified owner and cascade. Important declarations use reverse layer order. The stylesheet extraction added physical lines for component ownership and measurable dock reservation. The maintenance check retains the independent limits for important declarations, literal hex tokens, width breakpoints, plus informative, type-aware size reporting. Use `node tools/inspect-layout.mjs` for inventory and verify computed styles on the built app in both themes, forced colors and reduced effects.

## Token contract for inspection changes

| Role | Canonical value or owner | When to use it |
| --- | --- | --- |
| Decision text | `--inspection-decision-size` · at least 13 CSS px | Live quantities, deltas, comparison status, alert counts and scan guidance. Product identifiers and timestamp metadata are distinct roles and may stay compact. |
| Scan typography | `--font-inspection` for the placeholder; leave the workflow’s existing entry font | The scan dock owns placeholder font and ink, regardless of an inspection workflow's barcode instructions. |
| Control shape and size | `--beam-radius-pill`, `--touch-target-size`, `--beam-radius-panel` | Capsule controls, standard hit areas, and the outer Results shell. Do not use a decorative radius to replace print stock or receipt geometry. |
| Control accent | `--beam-control-accent` and `--beam-control-accent-ink` | Reuse the exact accent pair. Neutral action, high-contrast, and frosted overrides are separate cascade roles, not duplicates of this pair. |
| Scan stacking | `--beam-stack-scan-dock` | Keep the fixed control above content and below native modal dialogs. |

Last Scanned groups the brand, SKU and barcode directly above the product name in the same identity block. The card label and quantity band remain distinct. Row and scope glyph actions use a quiet hit area without their own glass; the parent paints scope or row status. Preserve visible focus and the mobile hit area independently of the glyph.

The Results title and its helper form one reading group. Collapse and filter remain separate controls. Compact screens omit the redundant helper so the controls and real results keep their space.

### Token migration

The 0.15a starting inventory counted 65 literal `font-size:10px`, 111 at `11px`, and 110 at `12px`; these counts do not tell which elements are used for a decision. The stylesheet also has multiple declarations of the global action role, including theme-specific fallback and scoped cascade overrides. Migrate by rendered role, not by global replacement.

1. Start with the shared console: compare Returns, Outbound, whole/specific Location and blind Returns in both themes. Protect the scan dock, labels and fixed actions. Check narrow reflow with long or localized content.
2. Next audit action tokens by actual state (normal, disabled, selected, forced colors). Consolidate an override only when its replacement preserves the computed pair on all consuming screens. Keep the exact scope of intentionally different inputs.
3. Then migrate reused spacing, corners, elevations and stacking in one component family at a time. Record before/after and retire superseded selectors when safe. A raw number is not a defect by itself, and print keeps its own dimensions.

Returns completion presentation belongs to `features/returns/completion-view.js`; the app and existing controllers still own sign-off, review actions and persistence.
Recent Input has no number column. A separate vertical scan rail aligns its number controls to the same product rows on desktop and phone.
The five visible entries run oldest to newest, with the latest at the bottom.
Number and product move together; active text is stronger without a row-edge
state stripe. Exception signals still fill the row. Tap a number or use Up/Down
when the rail is focused to review the last 15 entries in the scope. The scan ordinal sits to the left of the product and its timestamp stays to the right (one line on desktop, stacked on phones); the recent list leaves column titles to assistive technology. The readout
shows the selected ordinal and event; when reviewing an older scan it shows that
event’s own quantity. End or a new scan returns to the latest. The existing
header retains icon-only disclosure controls and accessible names; the redundant visible title and rail caption are omitted. Results coverage still excludes surplus
and unverified units, and a blind count has no denominator. Recent Input uses the product UI face for tabular quantities and clock readings; units and dates are secondary.

ASN and outbound carton capsules own the single live Results receipt, including the product comparison, filters and workflow actions. Hover only previews it; clicking, tapping or pressing Enter opens the interactive receipt. Both use the same optional backdrop. The capsule popup owns the only surface; Results supplies the disclosure, comparison and footer without its standalone paper frame. The Results heading owns the matched/planned count; ASN displays the order identifier there and does not repeat a progress block. Scanned discrepancy rows use one continuous status fill; zero scans keep the row neutral. Inventory and blind keep their existing ledger and footer.

The shared recent-input drawer reuses the inspection's live ledger and vertical scan
rail, not a copy. A side disclosure keeps scan entry separate; the utility toolbar
moves as a group to clear the right-hand sheet and returns on close. At narrow
widths the sheet is below navigation and above the scan dock. The sheet owns
its frosted material; scan status and quantity stay with the shared ledger.
