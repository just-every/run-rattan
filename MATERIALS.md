# Check two material kits offline

Use the checkout and Node 22.20.0. This exercise reads fictional rows with Rattan’s [kit reader](src/rattan/portal/materials.ts). It prints the materials locally. It saves nothing, opens no links and makes no changes to an installation.

## Write down what each pack needs

Loom moved from 27 to 28 December. Wheel kept its date. Both used the same PDF last week. Only Loom needs the new edition. Keep this packing list separate from the saved materials so you can spot an item that never arrived.

| Kit | Check time in UTC | Brochure | Other items |
| --- | --- | --- | --- |
| Loom | 21 Dec 2026, 09:00 | P12 | Insert I4 |
| Wheel | 21 Dec 2026, 09:00 | P12 | Diagram D2 |
| Loom, original launch | 27 Dec 2026, 08:00 | P12 | Insert I4 |
| Loom, new launch | 28 Dec 2026, 09:00 | P13 | Photo needed, version unknown. Leave the insert out. |
| Wheel | 28 Dec 2026, 09:00 | P12 | Diagram D2 needed |

## Make a local copy

Save this array as `workshop.json` in your home directory, outside the checkout. Keep an untouched copy before editing. Use only fictional materials in this exercise.

```json
[
  { "kind":"asset", "termsId":"loom", "id":"loom-book", "version":"P12", "title":"Brochure",
    "source":"Print register 12", "url":"https://workshop.invalid/shared.pdf",
    "publishedAt":"2026-12-17T09:00:00Z", "publishedBy":"fixture" },
  { "kind":"asset", "termsId":"wheel", "id":"wheel-book", "version":"P12", "title":"Brochure",
    "source":"Print register 12", "url":"https://workshop.invalid/shared.pdf",
    "publishedAt":"2026-12-17T09:00:00Z", "publishedBy":"fixture" },
  { "kind":"asset", "termsId":"loom", "id":"loom-insert", "version":"I4", "title":"Insert",
    "source":"Insert register 4", "url":"https://workshop.invalid/insert.pdf",
    "publishedAt":"2026-12-20T09:00:00Z", "publishedBy":"fixture" },
  { "kind":"asset", "termsId":"wheel", "id":"wheel-diagram", "version":"D2", "title":"Diagram",
    "source":"Drawing register 2", "url":"https://workshop.invalid/diagram.pdf",
    "publishedAt":"2026-12-17T09:00:00Z", "publishedBy":"fixture", "expiresAt":"2026-12-28T09:00:00Z" },
  { "kind":"asset", "termsId":"loom", "id":"loom-book", "version":"P13", "title":"Brochure",
    "source":"Print register 13", "url":"https://workshop.invalid/loom.pdf",
    "publishedAt":"2026-12-27T08:30:00Z", "publishedBy":"fixture" },
  { "kind":"asset", "termsId":"loom", "id":"loom-insert", "version":"I5", "title":"Insert",
    "source":"Withdrawal note 5", "url":"https://workshop.invalid/insert.pdf",
    "publishedAt":"2026-12-27T09:00:00Z", "publishedBy":"fixture", "expiresAt":"2026-12-27T09:00:00Z" }
]
```

- **Sharing a file.** Use the same URL and source with separate IDs for separately revised kits. `termsId` selects the kit in this example. The pair `kind` and `id` identifies one history across all kits.
- **Replacing a file.** Append a row under the same ID with a new version, date, source and URL. Keep the original. The launch date is the time you check the kit. `publishedAt` is when that version first applies.
- **Withdrawing an item.** Append a new version with `expiresAt` set to the withdrawal time, as for I5. Deleting the last row would uncover the old copy. The reader rejects unknown fields such as `retired` or `expiresOn`.

## Check the saved rows

Run this from the checkout. For another exercise, change the dates and the required IDs and versions in the checklists. In a checklist, use `null` for an unknown version. If you only have an item name, keep it open on your written list. Wait until you know the version and effective date before adding a row to the file.

```sh
node --experimental-strip-types --input-type=module - "$HOME/workshop.json" <<'NODE'
import { readFileSync } from 'node:fs'
import { emptyBook } from './src/rattan/model.ts'
import { kit } from './src/rattan/portal/materials.ts'
import { millis } from './src/rattan/portal/validation.ts'

const book = emptyBook()
book.extra.portal = JSON.parse(readFileSync(process.argv[2], 'utf8'))
for (const [name, at, needed] of [
  ['loom',  '2026-12-21T09:00:00Z', { 'loom-book': 'P12', 'loom-insert': 'I4' }],
  ['wheel', '2026-12-21T09:00:00Z', { 'wheel-book': 'P12', 'wheel-diagram': 'D2' }],
  ['loom',  '2026-12-27T08:00:00Z', { 'loom-book': 'P12', 'loom-insert': 'I4' }],
  ['loom',  '2026-12-28T09:00:00Z', { 'loom-book': 'P13', 'loom-photo': null }],
  ['wheel', '2026-12-28T09:00:00Z', { 'wheel-book': 'P12', 'wheel-diagram': 'D2' }],
]) {
  let rows
  try {
    rows = kit(book, '', name, true, millis(at)).materials
  } catch (error) {
    console.error('Cannot check', name, at, error.message)
    process.exitCode = 1
    continue
  }
  console.log(name, at)
  for (const row of rows) {
    console.log(JSON.stringify(row))
    if (row.kind === 'asset' && !Object.hasOwn(needed, row.id)) console.log('Leave out', row.id, row.version)
  }
  for (const [id, version] of Object.entries(needed)) {
    const item = rows.find(row => row.kind === 'asset' && row.id === id)
    if (!item) console.log('Missing', id, version ?? '(version unknown)')
    else if (item.issues.length) console.log('Replace', id, item.version, item.issues.join(', '))
    else if (version === null) console.log('Confirm version', id, item.version)
    else if (item.version !== version) console.log('Still need', id, version)
  }
}
NODE
```

## Decide what to set aside

On 21 December both kits have P12. At Loom’s original launch time P12 and I4 are still current. Half an hour later P13 replaces P12. At 09:00 the insert is withdrawn. For 28 December, use P13 and leave out I5, which is expired with a null URL. The photo is missing. Wheel still has P12. D2 expires exactly at the check time, so Wheel needs a current diagram. Neither pack is complete.

An empty `issues` list describes just that row. **Leave out** marks anything outside that day’s asset list, even if an older file still offers the URL. **Missing** means there is no matching asset. **Replace** means the file is present but unusable. **Still need** names a different required version. **Confirm version** asks you to check which edition belongs in the pack.

The latest version dated at or before the check wins. Keep distinct versions at the same instant in their original order. An identical repeat has no effect. An expired version stays visible with its source and dates. Leave it out of the pack. For text, `product_fact` identifies a company fact and `disclosure` identifies suggested copy. Neither describes someone’s own experience. Expired or unsupported copy has null text.

After an interruption, run the same check on the last complete file and compare both kits with your packing list. If a check fails, hold that pack. For a version conflict, look for two rows with the same kind, ID and version but different dates or contents. Preserve the original rows, redo the amendment in a copy with a fresh version and reopen it with the command above. An older file cannot know about a later withdrawal.
