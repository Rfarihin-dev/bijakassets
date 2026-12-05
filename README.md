# BijakAssets

BijakAssets helps a CCJP roster keeper open an existing Excel list, review class and position changes, and export an updated worksheet. The public example uses fictional data.

## Committee roster

1. Open a .xlsx file and choose the worksheet. The importer recognizes the CCJP headers and expands merged J/KUASA cells only across their merge ranges.
2. Edit a row directly or paste one update per line. Use Registration no., Class, Position. You can also supply a name before the registration number and a semester after the class. Example: 01, Member A, DEMO001, ABC4A, sem=4, Setiausaha.
3. Choose Preview updates. Updates with a unique matching registration number show the previous and proposed values before applying. Unmatched and ambiguous rows stay in the input for review.
4. Position order starts in the order found in the source sheet. Adjust it if needed and select Apply position order. Export Excel creates a new workbook for the selected sheet, including a separate Semester column. It does not clone the source workbook layout, signatures, extra columns, or other worksheets.

All roster files and edits stay in the browser session. The app suggests the semester for class codes such as ABC4A, which the roster keeper can correct. Direct edits to class do not overwrite an existing semester. Photo OCR is outside this version.

## Run locally

From the project directory, run a local HTTP server such as python -m http.server 8000 and open http://localhost:8000. The older equipment inventory workflow remains at /inventory.html and has a separate optional ILMU integration. The roster does not use that API.

## Third-party components

- SheetJS Community Edition 0.20.3, [Apache 2.0 license](vendor/SHEETJS-LICENSE.txt). The browser loads the included library from the same site. [SheetJS documentation](https://docs.sheetjs.com/docs/getting-started/installation/standalone/).
