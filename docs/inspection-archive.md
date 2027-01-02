# Selected inspection archives

A .beam file contains one selected completed inspection or a master archive. Anyone with a copy can read the plain records. Keep files in approved locations. A local copy does not confirm delivery or publication.

## Prepare the reader

From **Settings → Prepare offline reader**, open the separate reader on the reader’s browser. Prepare it while connected and bookmark its address. The reader can start afterward without network access. Preparation installs only verified static code and display assets for that route. It does not install a worker on the live inspection page, store a workbook, or cache a key or an inspection.

Keep older encrypted files, keys and their compatible reader together under the original access rules. This reader leaves those files locked. It cannot unlock them or change their protection.

If a previous export setting requires encryption, saving stays on hold. Choose **Allow a new unencrypted file** for a new export of the selected local completion only. The saved preference and outstanding deliveries remain unchanged.

## Use the record

- From an eligible completed history detail, choose **Export this inspection**. Outbound/Inventory and B2C Intake use their own histories; the two Returns inspection modes also offer the action in the selected completed count’s Share menu.
- The file reader shows the comparison as originally recorded and the usable scan evidence, not today’s RAW. An ordinary blind count has no planned quantity. A new launcher-based legacy comparison requires the updated reader and carries only the selected store’s normalized checked quantities and source-cell labels; it does not include the XLSX file, other stores, or operator names. A missing value stays unknown. At present, export from a work folder is limited to one selected inspection per .beam file. A pasted Inventory row retains its source row and import time without inventing a physical scan time. A missing required body, scope, plan, page or revision prevents export; legitimately absent evidence is labeled in the view.
- Plain files open offline without a key. Their checksums do not verify the author or source.
- A summary receipt confirms only a summary. Wait for a separate inbox receipt and verified inclusion in the signed master.

## Ownership

`src/inspection-archive/` owns bounded canonical framing, authenticated generation and scope, and the transport/policy boundary. Each workflow adapter owns projection and completeness across its existing durable persistence. `components/inspection-console/portable-view.js` only renders validated data. `src/archive-reader/` owns the separate cold reader; the build derives and verifies its explicit module graph and static cache limits. The default workbench CSP and existing reference/provider boundaries remain separate.

## Local master archive

In the prepared offline reader, choose **Master .beam archive**. Start one
archive for an explicit local workspace code or open a previous master. Add one
batch at a time. An unencrypted inspection has no authenticated workspace; its
assignment takes a deliberate confirmation. Locked or ambiguous files never
supply quantities. Older mixed masters can contain locked objects with no searchable protected
details. A locked member prevents saving a new master. Keep the original
master and all submitted files.

Search by recorded completion date, workflow or available operational identifiers.
In a work detail, inspect the current count, revisions, exact submitted originals,
and any retained decisions. An unchanged export or renamed copy is not another
inspection. A correction does not affect totals until confirmed. If recorded
scopes overlap, review them separately from nearby work and give the decision a
reason. Whole-location and carton counts from the same physical scope cannot
both contribute. Blind counts keep their actual-only interpretation. Downloads
are new files and never overwrite the input master or change live work. Keep the
previous known-good generation until a new copy has been written and reopened.

### Portable format and resource bounds

The master has a distinct Beam frame kind and a versioned bounded ZIP32 payload.
Its ZIP uses stored entries only: three owned JSON members for the manifest,
decision journal and derived catalog, and opaque digest-named original child
objects. There are no external links or nested child masters; adding another
master reconciles its individual originals without importing its decisions. The
manifest records catalog and journal digests. A corrupt derived catalog can be
rebuilt from the intact journal and verified members. A reopened directory labels accepted history as unverified until
its original bytes are checked. Verify originals on demand to identify damaged members; when a sole accepted representation is lost its
evidence no longer contributes. Preserve the input, report partial evidence,
and recover from the predecessor when the directory or journal cannot be
verified. Plain checksums are not signatures or proof of worker identity.

The version-one reader bounds the ZIP body to 64 MiB, the stored originals to
a 63 MiB admission budget, each canonical metadata member to 8 MiB, original
representations and decisions to 4,096 each, and result pages to 50. A dense
group of more than 64 comparable scopes is held rather than attempting every
comparison. Some batches will meet a metadata or byte boundary before reaching
the count limit. Cold unencrypted open reads bounded metadata; search does not
read the bodies. A protected master stays locked. A download request alone
does not confirm that a file was written to disk.

For isolated development checks, run `node tests/fixtures/protected-regression.mjs`
with the repository dependencies installed. The temporary fixture exercises
protected workflows with synthetic keys. It does not change the release build.
