# Check two material kits offline

Use the checkout and Node 22.20.0. This exercise reads fictional rows with Rattan’s [kit reader](src/rattan/portal/materials.ts). The command prints the materials locally. It saves nothing, opens no links and makes no changes to an installation.

## Choose the register and packing list

1. Use a separate record of the saves to identify the complete register for the kits through the check time. An earlier copy can miss a withdrawal. Neither a date in the filename nor the latest `publishedAt` proves the register is current.
2. Get the packing list for each kit and date independently of the register. Write down each expected `kind`, `id` and version. A list made from the returned rows would miss anything that never arrived.

If you cannot establish both, hold the pack. You can still compare the copies as history.

In this exercise Loom’s launch moved from 27 to 28 December. Wheel kept its date. Both used the same PDF last week. Only Loom needs the new edition.

The workshop log identifies `earlier.json` as complete for both kits through 27 December 2026 at 08:00 UTC and `workshop.json` through 28 December at 09:00 UTC. Use `workshop.json` for the new launch.

The packing list calls for a company fact about width (`product_fact`, `loom-width`, F1) and a suggested disclosure (`disclosure`, `loom-note`, N1) at every Loom check. Neither describes someone’s own experience. Wheel needs no text. Only the asset IDs in the table go into the command’s checklist.

| Kit | Check time in UTC | Brochure | Other assets |
| --- | --- | --- | --- |
| Loom, text only | 16 Dec 2026, 09:00 | — | — |
| Loom | 21 Dec 2026, 09:00 | `loom-book` P12 | `loom-insert` I4 |
| Wheel | 21 Dec 2026, 09:00 | `wheel-book` P12 | `wheel-diagram` D2 |
| Loom, original launch | 27 Dec 2026, 08:00 | `loom-book` P12 | `loom-insert` I4 |
| Loom, new launch | 28 Dec 2026, 09:00 | `loom-book` P13 | `loom-photo` needed, version unknown. Leave the insert out. |
| Wheel | 28 Dec 2026, 09:00 | `wheel-book` P12 | `wheel-diagram` D2 |

## Make a local copy

Save this array as `workshop.json` in your home directory, outside the checkout. Keep an untouched copy before editing. Use only fictional materials in this exercise.

Keep the original row order. The latest version dated at or before the check wins. When distinct versions of one item share the same `publishedAt`, the later row wins. An identical repeat has no effect. An expired version stays visible with its source and dates. Nothing older takes its place.

```json
[
  { "kind":"product_fact", "termsId":"loom", "id":"loom-width", "version":"F1", "title":"Roll width",
    "source":"Specification 1", "text":"Rolls are 90 cm wide.", "supported":true,
    "publishedAt":"2026-12-16T09:00:00Z", "publishedBy":"fixture" },
  { "kind":"disclosure", "termsId":"loom", "id":"loom-note", "version":"N1", "title":"Sample disclosure",
    "source":"Copy sheet 1", "text":"The workshop supplied the sample.",
    "publishedAt":"2026-12-16T09:00:00Z", "publishedBy":"fixture", "expiresAt":"2026-12-28T09:00:00Z" },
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

**The checklist accepts only asset IDs.** Adding `loom-width` to it would print the fact and then report `Missing loom-width F1` because the loop looks for an asset with that ID.

- For text alone, use `{}`. This still prints every row for that kit and time and marks any assets `Leave out`.
- For a mixed pack, list only the assets. Check the printed `product_fact` and `disclosure` rows separately against the written list.

Run this from the checkout. For another exercise, change the dates and required asset IDs and versions. Use `null` for an unknown asset version. If you only have an item name, keep it open on your written list. Wait until you know the version and effective date before adding a row to the file.

```sh
node --experimental-strip-types --input-type=module - "$HOME/workshop.json" <<'NODE'
import { readFileSync } from 'node:fs'
import { emptyBook } from './src/rattan/model.ts'
import { kit } from './src/rattan/portal/materials.ts'
import { millis } from './src/rattan/portal/validation.ts'

const book = emptyBook()
book.extra.portal = JSON.parse(readFileSync(process.argv[2], 'utf8'))
// Only asset IDs go in neededAssets. Use {} for text alone.
for (const [name, at, neededAssets] of [
  ['loom',  '2026-12-16T09:00:00Z', {}],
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
    if (row.kind === 'asset' && !Object.hasOwn(neededAssets, row.id)) console.log('Leave out', row.id, row.version)
  }
  for (const [id, version] of Object.entries(neededAssets)) {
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

For each kit and time, check text and assets separately against your packing list. An empty `issues` list describes just that row. The command can finish successfully with an incomplete pack.

**Text.** Match each expected row by both `kind` and `id`. Check the source and dates. Use the printed `text` only when the version matches, `issues` is empty and the text is present. For `expired` or `unsupported`, the text is `null`. Leave it out. If the row is absent or the version differs, mark the item as outstanding yourself. The loop never reports missing text.

**Assets.** Look for the required version, an empty `issues` list and a non-null `url`. The offline check cannot verify the file at that address.

- **Leave out** marks assets outside that day’s checklist, even if an older file still offers the URL.
- **Missing** means there is no matching asset.
- **Replace** means the asset row is present but unusable.
- **Still need** names a different required version.
- **Confirm version** asks you to check which edition belongs in the pack.

On 16 December both Loom text rows have empty `issues` and readable text. On 21 December both kits have P12. At Loom’s original launch time P12 and I4 are still current. Half an hour later P13 replaces P12. At 09:00 the insert is withdrawn.

| 28 December, 09:00 UTC | Usable | Leave out or replace |
| --- | --- | --- |
| Loom text | F1 has `"issues":[]` and reads “Rolls are 90 cm wide.” | N1 has `"issues":["expired"]` and `"text":null`. Find current wording. |
| Loom assets | Brochure P13 | Leave out I5, which is expired with a null URL. The photo is missing. |
| Wheel assets | Brochure P12 | D2 expires exactly at the check time. Wheel needs a current diagram. |

The only `Missing` line is for `loom-photo`. Neither pack is complete.

## Compare saved copies

To try the earlier save, put the first six rows through D2 in `$HOME/earlier.json`. Remove the trailing comma and close the array with `]`. Run the command again with `"$HOME/earlier.json"` in place of `"$HOME/workshop.json"`.

For 28 December the earlier file still offers P12 and I4 for Loom. You’ll see `Still need loom-book P13` and `Leave out loom-insert I4`. Wheel’s rows are unchanged. The earlier file cannot show the later replacement or withdrawal. Never restore wording or a URL from an earlier copy when the complete register withholds it.

After an interruption, identify the complete register again, rerun the check on it and compare both kits with the independent packing list. If a check fails, hold that pack. A missing or invalid required field can stop every kit.

For a version conflict, look for two rows with the same kind, ID and version but different dates or contents. Preserve the original rows, redo the amendment in a copy with a fresh version and reopen it with the command above. Simply appending a new version leaves the conflict in place.
