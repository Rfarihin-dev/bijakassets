import { clean, isBureau, isBureauLead, positionRankKey } from "./roster-data.js";

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const parser = new DOMParser();
const serializer = new XMLSerializer();
const sheetPath = "xl/worksheets/sheet1.xml";
const xml = (zip, path, XLSX) => decoder.decode(XLSX.CFB.find(zip, "/" + path)?.content ?? new Uint8Array());
const parse = (value) => parser.parseFromString(value, "application/xml");
const attr = (node, name) => node?.getAttribute(name) ?? "";

export function readExportTemplate(XLSX, bytes, workbook, name, members) {
  const zip = XLSX.CFB.read(new Uint8Array(bytes), { type: "array" });
  const book = parse(xml(zip, "xl/workbook.xml", XLSX));
  const relationships = parse(xml(zip, "xl/_rels/workbook.xml.rels", XLSX));
  const id = attr([...book.getElementsByTagName("sheet")].find((node) => attr(node, "name") === name), "r:id");
  const target = attr([...relationships.getElementsByTagName("Relationship")].find((node) => attr(node, "Id") === id), "Target");
  const source = parse(xml(zip, target.startsWith("/") ? target.slice(1) : "xl/" + target, XLSX));
  const styles = xml(zip, "xl/styles.xml", XLSX);
  const theme = xml(zip, "xl/theme/theme1.xml", XLSX);
  if (!styles || !members.length || !source.getElementsByTagName("sheetData").length) return null;
  const sheet = workbook.Sheets[name];
  const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
  if (!grid.some((row) => String(row[1]).trim().toUpperCase() === "NAMA"
    && /^(?:NOMBOR|NO\.?)[ ]+PENDAFTARAN$/i.test(String(row[2]).trim())
    && /^J[/\s]KUASA$/i.test(String(row[4]).trim()))) return null;
  const styleDoc = parse(styles);
  const fills = [...(styleDoc.getElementsByTagName("fills")[0]?.children ?? [])];
  const formats = [...(styleDoc.getElementsByTagName("cellXfs")[0]?.children ?? [])];
  const rowStyle = (row) => [...row.getElementsByTagName("c")].map((cell) => [attr(cell, "r").replace(/\d+$/, ""), attr(cell, "s")]);
  const red = (style) => {
    const format = formats[Number(style || 0)];
    const fill = fills[Number(attr(format, "fillId"))]?.getElementsByTagName("fgColor")[0];
    return /(?:FFC6C6|FFC7CE|FF0000)$/i.test(attr(fill, "rgb")) || attr(fill, "theme") === "5";
  };
  const first = Math.min(...members.map(({ sourceRow }) => sourceRow));
  const sourceRows = [...source.getElementsByTagName("row")];
  const header = sourceRows.filter((row) => Number(attr(row, "r")) < first).map((row) => ({
    number: Number(attr(row, "r")), height: attr(row, "ht"),
    cells: rowStyle(row).filter(([column]) => /^[A-E]$/.test(column)).map(([column, style]) =>
      [column, style, sheet[column + attr(row, "r")]?.v ?? ""]),
  }));
  const styleByRow = new Map(sourceRows.map((row) => [Number(attr(row, "r")), { height: attr(row, "ht"), cells: Object.fromEntries(rowStyle(row)) }]));
  const groups = new Set();
  let leadExample;
  let normalExample;
  for (const member of members) {
    const style = styleByRow.get(member.sourceRow);
    const key = positionRankKey(member.position);
    if (!isBureau(member.position)) continue;
    if (!groups.has(key) && red(style?.cells.B)) {
      member.originalLead = key;
      leadExample ??= style;
    } else if (!red(style?.cells.B)) normalExample ??= style;
    groups.add(key);
  }
  return {
    styles, theme, header, first, leadExample, normalExample,
    rows: Object.fromEntries(members.map(({ sourceRow }) => [sourceRow, styleByRow.get(sourceRow)])),
    redStyles: formats.map((_, index) => index).filter((index) => red(index)).map(String),
    columns: [...source.getElementsByTagName("col")].filter((col) => Number(attr(col, "min")) <= 5)
      .map((col) => ({ min: attr(col, "min"), max: Math.min(5, Number(attr(col, "max"))), width: attr(col, "width") })),
    headerMerges: (sheet["!merges"] ?? []).filter(({ e }) => e.r + 1 < first && e.c < 5).map((merge) => XLSX.utils.encode_range(merge)),
  };
}

const escape = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch])
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

function cell(column, row, value, style = "") {
  const address = `${column}${row}`;
  const attributes = `r="${address}"${style ? ` s="${style}"` : ""}`;
  if (typeof value === "number") return `<c ${attributes}><v>${value}</v></c>`;
  if (!value) return `<c ${attributes}/>`;
  return `<c ${attributes} t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}

function rowXml(number, height, cells) {
  return `<row r="${number}"${height ? ` ht="${height}" customHeight="1"` : ""}>${cells.join("")}</row>`;
}

export function writeRosterExport(XLSX, members, template, sheetName, book) {
  const generated = XLSX.write(book, { bookType: "xlsx", type: "array" });
  const zip = XLSX.CFB.read(new Uint8Array(generated), { type: "array" });
  const first = template?.first ?? 2;
  const merges = [...(template?.headerMerges ?? [])];
  const rows = template?.header.map(({ number, height, cells }) =>
    rowXml(number, height, [
      ...cells.map(([column, style, value]) => cell(column, number, value, style)),
      ...(number === first - 1 ? [cell("F", number, "SEMESTER"), cell("G", number, "JANTINA")] : []),
    ])) ?? [rowXml(1, "", ["BIL", "NAMA", "NOMBOR PENDAFTARAN", "KELAS", "J/KUASA", "SEMESTER", "JANTINA"].map((label, i) =>
    cell("ABCDEFG"[i], 1, label)))];
  for (let i = 0; i < members.length;) {
    const head = members[i];
    const group = isBureau(head.position);
    let next = i + 1;
    while (group && next < members.length && positionRankKey(members[next].position) === positionRankKey(head.position)) next++;
    if (next - i > 1) merges.push(`E${first + i}:E${first + next - 1}`);
    for (let index = i; index < next; index++) {
      const member = members[index];
      const saved = template?.rows[member.sourceRow];
      const leader = group && index === i;
      const styles = { ...(saved?.cells ?? template?.normalExample?.cells) };
      if (!template && leader) for (const column of "ABCD") styles[column] = "1";
      if (template && (leader || Object.values(styles).some((style) => template.redStyles.includes(style)) && group)) {
        const preferred = leader ? template.leadExample : template.normalExample;
        for (const column of "ABCD") styles[column] = preferred?.cells[column] ?? styles[column];
      }
      const values = [index + 1, member.name, member.id, member.className, index === i && group ? clean(member.position).replace(/^ketua\s+/i, "") : group ? "" : member.position, member.semester, member.gender];
      rows.push(rowXml(first + index, saved?.height ?? "", values.map((value, j) => cell("ABCDEFG"[j], first + index, value, styles["ABCDE"[j]]))));
    }
    i = next;
  }
  const counts = members.reduce((all, { gender }) => {
    all[gender === "L" || gender === "P" ? gender : "unknown"]++;
    return all;
  }, { L: 0, P: 0, unknown: 0 });
  const totals = first + members.length + 1;
  for (const [index, [label, count]] of [["Lelaki", counts.L], ["Perempuan", counts.P], ["Belum disahkan", counts.unknown], ["Jumlah", members.length]].entries()) {
    rows.push(rowXml(totals + index, "", [cell("B", totals + index, label), cell("C", totals + index, count)]));
  }
  const columns = template?.columns ?? [6, 55, 21, 12, 25].map((width, index) => ({ min: index + 1, max: index + 1, width }));
  const hidden = template ? ' hidden="1"' : "";
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:G${totals + 3}"/><cols>${columns.map(({ min, max, width }) => `<col min="${min}" max="${max}" width="${width}" customWidth="1"/>`).join("")}<col min="6" max="7" width="12" customWidth="1"${hidden}/></cols><sheetData>${rows.join("")}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` : ""}</worksheet>`;
  const replacePart = (part, value) => {
    XLSX.CFB.utils.cfb_del(zip, part);
    XLSX.CFB.utils.cfb_add(zip, part, encoder.encode(value));
  };
  replacePart(sheetPath, sheet);
  if (template?.styles && template.leadExample) replacePart("xl/styles.xml", template.styles);
  else {
    const styleDoc = parse(template?.styles ?? xml(zip, "xl/styles.xml", XLSX));
    const fills = styleDoc.getElementsByTagName("fills")[0];
    const xfs = styleDoc.getElementsByTagName("cellXfs")[0];
    const ns = styleDoc.documentElement.namespaceURI;
    const fill = styleDoc.createElementNS(ns, "fill");
    const pattern = styleDoc.createElementNS(ns, "patternFill");
    const color = styleDoc.createElementNS(ns, "fgColor");
    pattern.setAttribute("patternType", "solid");
    color.setAttribute("rgb", "FFFFC6C6");
    pattern.append(color);
    fill.append(pattern);
    const lead = xfs.children[0].cloneNode(true);
    lead.setAttribute("fillId", fills.children.length);
    lead.setAttribute("applyFill", "1");
    fills.append(fill);
    xfs.append(lead);
    fills.setAttribute("count", fills.children.length);
    xfs.setAttribute("count", xfs.children.length);
    const xmlWithLead = !template ? sheet.replace(/ s="1"/g, ` s="${xfs.children.length - 1}"`) : sheet;
    if (!template) replacePart(sheetPath, xmlWithLead);
    replacePart("xl/styles.xml", serializer.serializeToString(styleDoc));
  }
  if (template?.theme) replacePart("xl/theme/theme1.xml", template.theme);
  const bytes = XLSX.CFB.write(zip, { fileType: "zip", type: "array", compression: true });
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (sheetName || "CCJP").replace(/[^\p{L}\p{N} -]/gu, "-") + " - updated.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
