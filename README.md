# BijakAssets — Asset Check (MVP)

A browser-only tool for reviewing equipment inspection notes — no account, backend, telemetry, or network transfer. Built for IT assistants / inventory keepers to review and fix records after inspecting equipment, then export a CSV. Tagline: "Check equipment records before exporting to Excel."

## How to open

Open `index.html` directly in a browser (double-click the file), or run a simple static server:

```
python -m http.server 8000
# then open http://localhost:8000
```

## Input format

One record per line:

```
Asset ID | Location | Status
```

- Blank lines are ignored; each record's original line number is shown and preserved.
- Lines with a wrong separator are flagged "Wrong format" — you can re-edit the original text without losing the note.
- Detected issues: empty asset ID, duplicate IDs (compared after trimming & case-insensitively), empty location, empty status, wrong format. Records are never merged or removed automatically.

## CSV export

The **Export CSV** button is enabled only when there are records and all issues are resolved. The downloaded file is named `bijakassets.csv` and uses the header `Asset ID,Location,Status`, quotes values correctly, includes a UTF-8 BOM for Excel, and prefixes values that look like formulas (`=`, `+`, `-`, `@`, tab) with `'` so Excel won't interpret them as formulas. Record order is preserved.

## Sample data

The **Use sample data** button loads:

```
LAB-014 | Lab 2 | Working
lab-014 | Lab 3 | Needs inspection
LAB-016 | | Working
```

This sample intentionally contains two records with the same ID (`lab-014`, letter case ignored) and one empty location (LAB-016). After fixing the issues, all three records can be exported.

## Data limits

- All processing happens in the browser; there is no persistent storage — close the tab and the data is gone.
- No size limit is enforced, but the tool is designed for typical inspection note lists (hundreds of lines), not thousands.
- CSV export only; there is no file import.

## Tests performed (Node sandbox; browser check by Codex)

- Sample data: the summary shows **2 duplicate records** (lab-014, letter case ignored) and 1 empty location; export is blocked.
- P0 flow: after the user changes row 2's ID to `LAB-015` and fills row 3's location, all issues are zero and export is enabled — edits are no longer overwritten by `revalidate()` (P0 fix).
- Error flags update live on both records of a duplicate ID pair without rebuilding the DOM (typing focus is preserved).
- Literal IDs like `constructor` are counted with a Map, not a plain object.
- Wrong-format lines: flagged with the original text + line number; fixing via the "Fix this line" field updates ID/location/status and can proceed.
- CSV: commas, quotes, Unicode characters (UTF-8 BOM), and values like `=SUM(A1:A2)` are protected from Excel formula interpretation.

## Not done yet / not yet tested in a real browser

- End-to-end CSV download and the exported-count confirmation in the UI — Codex will repeat the browser test and download the CSV.
- Keyboard navigation, mobile vs desktop widths — provided in CSS/ARIA but not yet visually confirmed.
- Local draft storage (localStorage), automated tests (unit/E2E).

## Files changed

- `index.html` (new), `styles.css` (new), `app.js` (new), `README.md` (new).
