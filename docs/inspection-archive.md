# Selected inspection archives

A `.beam` file is a read-only copy of one selected completed inspection. It is unencrypted by default: anyone with a plain file can read it. Encrypted files require the approved reader or recovery credential. It is not a backup, a delivery receipt, or permission to restore, finish, or change work. The live console, JSON and XLSX reports, and provider destinations keep their existing rules.

## Prepare keys only for encrypted files

From **Settings → Prepare offline reader**, open the separate reader on the reader’s browser. Prepare it while connected and bookmark its address. The reader can start afterward without network access. Preparation installs only verified static code and display assets for that route. It does not install a worker on the live inspection page, store a workbook, or cache a key or an inspection.

Under **Reader and recovery keys**, create one reader key on the receiving device and a separate recovery key with a PRF-capable roaming security key. Save each protected `.beam-key` separately from the inspection and retain its corresponding credential. Use the same workspace code and key generation. Confirm the public recipient details and each fingerprint from an independent trusted exchange, not from a file or the message carrying its public recipient. Routine approval stays in the current writer tab. If the browser, prepared origin or authenticator cannot supply a verified PRF result, remain locked.

A replacement creates and independently verifies both fresh recipients at a higher generation. The new generation protects future files; old distributed bytes may still open with their original keys. There is no offline claim that past copies were revoked, no network key directory and no compatible plaintext fallback. An encrypted verification digest is not a signature or author certification.

## Use the record

- From an eligible completed history detail, choose **Export this inspection**. Outbound/Inventory and B2C Intake use their own histories; the two Returns inspection modes also offer the action in the selected completed count’s Share menu.
- The file reader shows the comparison as originally recorded and the usable scan evidence, not today’s RAW. An ordinary blind count has no planned quantity. A new launcher-based legacy comparison requires the updated reader and carries only the selected store’s normalized checked quantities and source-cell labels; it does not include the XLSX file, other stores, or operator names. A missing value stays unknown. At present, export from a work folder is limited to one selected inspection per .beam file. A pasted Inventory row retains its source row and import time without inventing a physical scan time. A missing required body, scope, plan, page or revision prevents export; legitimately absent evidence is labeled in the view.
- Open according to the file’s mode, not the current export setting. Unencrypted files require no key. Encrypted files require an authorized credential and separate protected key file. Closing the reader does not create or recover work. Opening from a live console pauses input only in that modal and returns to the same scope.
- To change protection, explicitly save a new copy. It preserves evidence and source representation identity, not authorship or trust. A missing key must not cause an encrypted save to fall back to plain.

## Ownership

`src/inspection-archive/` owns bounded canonical framing, authenticated generation and scope, and the transport/policy boundary. Each workflow adapter owns projection and completeness across its existing durable persistence. `components/inspection-console/portable-view.js` only renders validated data. `src/archive-reader/` owns the separate cold reader; the build derives and verifies its explicit module graph and static cache limits. The default workbench CSP and existing reference/provider boundaries remain separate.
