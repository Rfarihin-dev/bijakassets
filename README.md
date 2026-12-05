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

## Verification

- The demonstration data flags two duplicate records and one missing location. Export becomes available once both issues are fixed.
- Browser checks covered the empty and populated desktop layout, a 390 px viewport, the keyboard shortcut for review, malformed-line recovery, and CSV download.
- The exported file retains record order and handles quoted text and commas.

## Interface references

- [IBM Carbon data table guidance](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines) informed the placement of the review toolbar.
- [GOV.UK error summary guidance](https://design-system.service.gov.uk/components/error-summary/) informed the pairing of summary counts with inline messages.
