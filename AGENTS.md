# Beam repository guidance

## Before changing anything

- Read this file and the relevant parts of [architecture](docs/architecture.md), the [UX register](docs/ux-register.md), and the [design ownership map](docs/design-system.md). For assigned work, read the current work card and relevant evidence. Confirm the branch, the baseline, and the owners of the behavior and data affected.
- Preserve the latest accepted product behavior. Resolve conflicting advice against the user's latest explicit decision, the current built behavior, and the relevant data and authority contracts. Prefer a narrower implementation that meets the intent. Ask only if the change would alter workflow meaning, data disclosure, permissions, or a destructive effect outside the agreed scope.
- Use the existing stack. Keep commits focused and independently verifiable. Use normal integration and preserve other work; do not replace whole files or copy a preview branch wholesale. Product commits and pushes use the authorized `damagedring` identity.

## Build and preserve

- Shared components own shared presentation; each workflow owns its scope, labels, layout differences, and domain commands. Keep browser and provider effects behind their existing boundaries. Share inspection UI without conflating Returns, Outbound, Inventory, or blind counts; never invent a planned total for a blind inspection.
- Reuse the established components, tokens, grid, focus, and interaction helpers before adding styles or overrides. Use the Exitbind design pack for design work. Keep decision-critical on-screen status, counts, and scan guidance at least 13 CSS px; distinguish compact metadata and print from operational text. Check relevant mobile/desktop, light/dark, keyboard, and scroll states on the built app.
- Protect unrelated behavior: scan identity, quantities, ordering, selection, focus, drafts, completion, undo, and print/export scope. Test relevant navigation and recovery paths, not just the happy path. Action dialogs must not accept incidental scanner keys; keep the browser's unsaved-tab protection.
- Preserve offline operation and compatible recovery/export formats. Keep stable scope, identity, provenance, and authorization distinct from what the view shows. A recovery failure is not an empty result. Do not change retention, wipe drafts, or lose audit evidence as incidental cleanup. For changes on the scan/save hot path, test a realistic long session and actual durable saves.
- Keep Default local. Use only authorized provider destinations and minimal approved data; preserve original queued destinations and recheck permission before sensitive or asynchronous effects. Keep real RAW, contacts and credentials out of tests, logs, previews and public assets; use synthetic examples. Do not weaken security controls to pass integration.
- Follow the architecture size guidance as a cohesion review, not a line-count target. Review dense modules as well as long ones; don't compress lines or split a responsibility to satisfy a metric. Update the UX register for changed behavior and the owner map when ownership moves. Keep operational cases and rationale in internal work reports; public code and commits describe observable behavior.

## Verify and deliver

- Treat implementation, cleanup of affected owners, regression checks, rendered review, and the latest candidate's terminal CI as one task. New feedback updates that task; rerun the evidence it invalidates. Check intended visual changes against expected, actual, and diff before changing a baseline. Preserve each gate's purpose and investigate failures from its own logs and artifacts; do not loosen checks to hide them.
- Before publishing a UI candidate, run the affected visual scenes first with `npm run test:visual -- --grep <scene>` on the staged product. Inspect the expected, actual and diff for intended changes before a baseline update. Keep any measured raster tolerance local to the affected scene; do not auto-update snapshots in hosted CI.
- Report separately: preview available, verification in progress, exact candidate verified, and deployed. Record the final SHA, relevant checks, terminal CI result, and real limits. Automated browser or synthetic provider checks do not certify a physical scanner, a phone, or a live provider.
- Promote or change access only within the authorized release scope. Keep an unselected public baseline unchanged. When release is authorized, verify the exact built artifact on its intended origin; don't treat a push, merge, preview, or build as a deployment.
