# BijakAssets

![BijakAssets banner showing a CCJP member move from third to second after a role update](docs/bijakassets-banner.svg)

BijakAssets helps a CCJP roster keeper open an existing Excel list, review class and position changes, and export an updated worksheet. The public example uses fictional data.

## Committee roster

1. Open a .xlsx file and choose the worksheet. The importer recognizes the CCJP headers and expands merged J/KUASA cells only across their merge ranges.
2. Edit a row directly or paste one update per line. Start with the registration number or a unique part of the member's name and provide only the fields to change. Example: `DEMO001, ABC4A`, `Member B, Setiausaha`, or `DEMO001, sem=4`. To update a name, use `DEMO001, name=Member Alpha`.
3. Choose Preview updates. A unique match shows the previous and proposed values. If several members match, enter a fuller name or the No. Pendaftaran.
4. The roster reorders by position when changes are applied. Numbered positions use Roman numerals, such as Timbalan Pengerusi II. The default order lists leadership first, followed by committees and members. Set your own hierarchy under Position order if needed. Export Excel creates a new workbook for the selected sheet with a separate Semester column. It does not clone the source workbook layout, signatures, extra columns, or other worksheets.

All roster files, photos and edits stay in the browser session. The app suggests semester when importing class codes such as ABC4A. Quick class changes preserve the existing semester unless a semester is supplied. Use **Full table** to expand the ledger and **Undo** to reverse the last row deletion.

## Scan a paper list

Choose a clear PNG, JPEG or WebP photo. The first scan downloads OCR software and language data. The image itself is read in the browser. The review shows the photo alongside editable text. Compare the detected changes with the current roster or preview the rows for a new roster. Confirm after checking names, registration numbers and fields against the photo.

## Ask ILMU

Open **Ask ILMU** in Quick updates, enter the member separately, then describe the requested class, semester or position change in Malay or English. The browser matches the member before it sends the change description to ILMU. Review the proposed values and apply them to update the roster.

Set `ILMU_API_KEY`, `ILMU_MODEL`, and a private `ILMU_ROSTER_CODE` of at least 16 characters in the deployment environment to enable the assistant. An existing `ILMU_EXTRACT_CODE` can be used when `ILMU_ROSTER_CODE` is unset. Quick updates remains available without ILMU access.

## Run locally

From the project directory, run a local HTTP server such as python -m http.server 8000 and open http://localhost:8000. Manual roster tools and photo scanning work on this static server. The ILMU features require the corresponding server-side API routes. The older equipment inventory workflow remains at /inventory.html.

## Third-party components

- SheetJS Community Edition 0.20.3, [Apache 2.0 license](vendor/SHEETJS-LICENSE.txt). The browser loads the included library from the same site. [SheetJS documentation](https://docs.sheetjs.com/docs/getting-started/installation/standalone/).
- [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1), [Apache 2.0 license](vendor/TESSERACT-LICENSE.txt), with its WebAssembly core and English OCR language data.
