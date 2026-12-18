# Beam

Beam is a browser workspace for warehouse inspection. It brings order references, barcode scans, quantity checks, and inspection history together without replacing your warehouse management system.

**[Open Beam](https://damagedring.github.io/beam/)** · [About Beam](https://damagedring.github.io/beam/landing/) · [Public releases](docs/releases.md)

## Workflows

- **Returns:** Find return orders, verify quantities against an ASN or an attached legacy workbook, or count without a reference.
- **Outbound:** Find an order or carton, compare scans with picking data, and review saved inspections.
- **B2C Intake:** Record incoming return parcels and review intake history.
- **Inventory:** Compare physical counts with reference data by location and, where applicable, by carton.

## Data and recovery

The default build processes reference files in the browser and uses browser storage for local work. Use supported exports for records you need to keep outside that browser profile. Inspection archives support plain and protected exports; protected files require a registered key. The separately configured organization mode has its own access and provider requirements.

## Documentation

- [Workflow behavior and limits](docs/ux-register.md)
- [Inspection archives](docs/inspection-archive.md)
- [Security and data handling](docs/security.md)
- [Architecture](docs/architecture.md) and [design system](docs/design-system.md)
- [Report an issue](https://github.com/damagedring/beam/issues). Use synthetic examples and leave out customer records and credentials.

## Development

Use Node.js 24 or later. Run `npm ci`, `npm run build`, then `npm run serve`; the server prints the local URL. Run `npm run check:maintenance` and `npm run test:unit` for local checks. For browser tests, install the test browser with `npx playwright install chromium` before running `npm test`.

For changes limited to this README, `AGENTS.md`, or Markdown in `docs/`, CI reports the documentation check without running application tests. Changes to the app, workflows, or the packaged `LICENSE` still run the full checks.

## License

**Free for personal and internal business use.** Individuals and companies can use unmodified Beam without asking for permission. Using Beam to inspect client inventory and share your own results is allowed. The license does not grant permission to modify, redistribute, or sell Beam, or offer Beam itself as a service.

Beam is source-available under the [Beam Internal Use License 1.0](LICENSE). Third-party assets and dependencies retain their own terms and notices. Earlier copies retain the [terms they were originally distributed under](https://github.com/damagedring/beam/blob/82227458317f39761993cd62d145d471209c4806/LICENSE).
