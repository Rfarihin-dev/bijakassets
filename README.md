# BijakAssets

![BijakAssets banner showing a CCJP member move from third to second after a role update](docs/bijakassets-banner.svg)

BijakAssets helps a CCJP roster keeper open an existing Excel list, review class and position changes, and export an updated worksheet. The public example uses fictional data.

## Committee roster

1. Open a .xlsx file and choose the worksheet. The importer recognizes the CCJP headers and expands merged J/KUASA cells only across their merge ranges.
2. In **Update by name**, enter a short name and describe the change. For multiple lines at once, expand **Batch updates**. For example, paste `Member B, Setiausaha` or `DEMO001, sem=4`. To update a name via Batch updates, use `DEMO001, name=Member Alpha`. You can also edit rows directly.
3. Preview the changes before applying them. If several members match, enter a fuller name or the No. Pendaftaran.
4. The roster reorders after a change. Pengerusi / Senator comes first, followed by Timbalan Pengerusi. Use **Position order** to arrange the other roles.
5. **Export Excel** creates a new workbook for the selected roster. CCJP imports carry their title, table styles and column widths into the export. Matching bureaus share a merged J/KUASA cell, and the first member of each bureau is marked red. The export counts Jantina values from the roster or its explicit name markers (bin, binti, A/L, A/P, AL and AP). Use the selector to correct a result or set a missing value. The CCJP layout keeps the Semester and Jantina data in hidden columns.

Roster data stays in the browser session. The app guards navigation while a roster is open and restores the roster after refresh in the same tab. Use **Export Excel** for a file you can keep. The app suggests semester when importing class codes such as ABC4A. Quick class changes preserve the existing semester unless a semester is supplied. Use **Full table** to expand the ledger and **Undo** to reverse the last row deletion.

## Scan a paper list

Choose a clear PNG, JPEG or WebP photo. The first scan downloads OCR software and language data. The image itself is read in the browser. The review shows the photo alongside editable text. Compare the detected changes with the current roster or preview the rows for a new roster. Confirm after checking names, registration numbers and fields against the photo.

## Update by name

In **Update by name**, enter the member separately, then describe the requested class, semester or position change in Malay or English. The browser matches the member before it sends the change description to ILMU. Review the proposed values and apply them to update the roster.

Set `ILMU_API_KEY` and `ILMU_MODEL` in the deployment environment to enable the assistant. ILMU AI limits request volume per server instance. Batch updates stays available if the assistant is busy.

## Run locally

From the project directory, run a local HTTP server such as python -m http.server 8000 and open http://localhost:8000. Manual roster tools and photo scanning work on this static server. The ILMU features require the corresponding server-side API routes. The older equipment inventory workflow remains at /inventory.html.

## Third-party components

- SheetJS Community Edition 0.20.3, [Apache 2.0 license](vendor/SHEETJS-LICENSE.txt). The browser loads the included library from the same site. [SheetJS documentation](https://docs.sheetjs.com/docs/getting-started/installation/standalone/).
- [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1), [Apache 2.0 license](vendor/TESSERACT-LICENSE.txt), with its WebAssembly core and English OCR language data.
