# Beam design ownership

Beam uses shared tokens for color, typography and controls. Workflow views choose which facts to show and where their controls sit. The status palette in `src/styles/tokens/status.css` distinguishes a recorded scan verdict, current quantity coverage and work that needs review. Recorded excess rows and their progress markers share one warning fill. The recent ledger and comparison tables use their own surfaces and dividers.

| Role | Source owner |
| --- | --- |
| Latin and Hangul type stacks, screen and print roles | `styles/tokens/typography.css` |
| Touch dimensions and circular control geometry | `styles/tokens/controls.css`, `styles/control-geometry.css` |
| Navigation, inspector hierarchy and overview regions | `styles/header-navigation.css`, `styles/inspection-rail.css`, `styles/inspection-layout.css` |
| Inspector material, readout, Results and scan dock | `components/inspection-console/`: `material.css` and `ledger.css` own surface and row material, `last-scan.css` owns the readout, `results.css` owns the Results card and actions, `mobile-density.css` owns compact layout and `scan-dock.css` owns the anchored input. |
| Dialog glass and reduced-effects behavior | `styles/frosted-surfaces.css`, `styles/glass.css` |
| Receipt stock, expanded paper dialog and scrolling | `styles/receipt-paper.css`, `components/folder-reel/expanded-paper.css` |
| Returns receipt and quantity views | `features/returns/folder-preview.css`, `receipts.css` and `quantities.css` |
| Outbound cartons, detachable receipts and picking layout | `features/cartons/workspace.css` and `outbound-receipts.css` |
| Product identity, labels and inspection documents | `components/product-identity/view.css`, `components/product-labels/view.css`, `components/print/inspection-report.css` |

Geist leads Latin display text, and bundled Pretendard supplies Hangul. Scan input uses Source Code Pro for Latin. The on-screen label sample shows the chosen content and quantity with the print reading stack. Physical labels and their fit probe share the display font and label document weights. The probe waits for fonts and verifies the full content at the selected stock size before opening print.

`platform/scan-dock.js` owns dock observation independent of the camera; `platform/inspection-reading-anchor.js` owns the reading anchor. The shared scan dock reserves its observed height in the active inspection, including safe area and the emulated viewport inset when the scan field has focus. Recent events and comparison tables scroll within their own surfaces where the workflow calls for it. Returns Location and Outbound Each/FULL remain workflow controls. The Returns and Outbound paper dialogs share a layout and scrolling surface while each workflow owns its rows, output and selected scope.

`styles/layers.css` fixes layer order. The build reads the physical groups in `tools/source-assets.mjs`. Important declarations use reverse layer order. The stylesheet extraction added physical lines for component ownership and measurable dock reservation. The maintenance check retains the independent limits for important declarations, literal hex tokens, width breakpoints, plus informative, type-aware size reporting. Use `node tools/inspect-layout.mjs` for inventory and verify computed styles on the built app in both themes, forced colors and reduced effects.

The inspection sequence presents the last 15 entries in scope, oldest to newest;
Recent Input shows the same window's last five with the newest at the bottom.
The sequence preserves scan verdicts instead of using current SKU coverage to
recolor an earlier scan. The light inspection palette keeps the rail dark, uses
one full-row signal for unidentified entries, and colors the comparison delta
cell without changing the other cells. Results coverage counts verified units
against the selected scope's expected quantity (never surplus or unverified
units). Blind Returns contains only a physical count, without a denominator.
The strip remains available with Recent Input collapsed. Enter or tapping the
strip toggles that ledger. With the strip focused, Left/Right reviews the
selected scan in the product card and shows that entry's own quantity, not a
reconstructed historical total. It never changes undo or completion targets.
