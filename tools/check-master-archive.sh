#!/bin/bash
set -euo pipefail
npm run build
npm run check:maintenance
npm run test:unit
npx playwright test master-archive.flow.spec.mjs
