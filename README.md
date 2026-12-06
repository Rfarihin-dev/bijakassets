# BijakAssets

![BijakAssets banner showing a CCJP member move from third to second after a role update](docs/bijakassets-banner.svg)

BijakAssets helps a CCJP roster keeper open an existing Excel list, review class and position changes, and export an updated worksheet. The public example uses fictional data.

## Committee roster

1. Open a .xlsx file and choose the worksheet. The importer recognizes the CCJP headers and expands merged J/KUASA cells only across their merge ranges.
2. Edit a row directly or paste one update per line. Start with the registration number or a unique name prefix and provide only the fields to change. Example: `DEMO001, ABC4A`, `Member B, Setiausaha`, or `DEMO001, sem=4`. To update a name, use `DEMO001, name=Member Alpha`.
3. Choose Preview updates. Updates with a unique matching registration number show the previous and proposed values before applying. Unmatched and ambiguous rows stay in the input for review.
4. Position order starts in the order found in the source sheet. Adjust it if needed and select Apply position order. Export Excel creates a new workbook for the selected sheet, including a separate Semester column. It does not clone the source workbook layout, signatures, extra columns, or other worksheets.

All roster files, photos and edits stay in the browser session. The app suggests semester when importing class codes such as ABC4A. Quick class changes preserve the existing semester unless a semester is supplied. Use **Full table** to expand the ledger and **Undo** to reverse the last row deletion.

## Scan a paper list

Choose a clear PNG, JPEG or WebP photo. The first scan downloads OCR software and language data. The image itself is read in the browser. Check the editable OCR text against the picture before using it. Create a draft roster from the names and registration numbers found, or preview scanned updates against an open workbook. OCR can misread names, character lookalikes and handwritten or merged sections, so compare the draft with the source.

## Run locally

From the project directory, run a local HTTP server such as python -m http.server 8000 and open http://localhost:8000. The older equipment inventory workflow remains at /inventory.html and has a separate optional ILMU integration. The roster does not use that API.

## Third-party components

- SheetJS Community Edition 0.20.3, [Apache 2.0 license](vendor/SHEETJS-LICENSE.txt). The browser loads the included library from the same site. [SheetJS documentation](https://docs.sheetjs.com/docs/getting-started/installation/standalone/).
- [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1), [Apache 2.0 license](vendor/TESSERACT-LICENSE.txt), with its WebAssembly core and English OCR language data.
