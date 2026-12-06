import { clean, findHeader, isCommitteeGroup, isBureauLead, positionRankKey, memberGender } from "./roster-data.js";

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
  const end = XLSX.utils.decode_range(sheet["!ref"]).e;
  const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, range: { s: { r: 0, c: 0 }, e: end }, defval: "" });
  const headerInfo = findHeader(grid);
  if (!headerInfo || headerInfo.row === 0 || ["name", "id", "className", "position"]
    .some((key, index) => headerInfo.columns[key] !== index + 1)) return null;
  const styleDoc = parse(styles);
  const fills = [...(styleDoc.getElementsByTagName("fills")[0]?.children ?? [])];
  const formats = [...(styleDoc.getElementsByTagName("cellXfs")[0]?.children ?? [])];
  const rowStyle = (row) => [...row.getElementsByTagName("c")].map((cell) => [attr(cell, "r").replace(/\d+$/, ""), attr(cell, "s")]);
  const leaderFill = (style, includeTheme = true) => {
    const format = formats[Number(style || 0)];
    const fill = fills[Number(attr(format, "fillId"))]?.getElementsByTagName("fgColor")[0];
    return /(?:FFC6C6|FFC7CE|FF0000)$/i.test(attr(fill, "rgb")) || (includeTheme && attr(fill, "theme") === "5");
  };
  const first = Math.min(...members.map(({ sourceRow }) => sourceRow));
  const sourceRows = [...source.getElementsByTagName("row")];
  const header = sourceRows.filter((row) => Number(attr(row, "r")) < first).map((row) => ({
    number: Number(attr(row, "r")), height: attr(row, "ht"),
    cells: rowStyle(row).filter(([column]) => /^[A-E]$/.test(column)).map(([column, style]) =>
      [column, style, sheet[column + attr(row, "r")]?.v ?? ""]),
  }));
  const styleByRow = new Map(sourceRows.map((row) => [Number(attr(row, "r")), { height: attr(row, "ht"), cells: Object.fromEntries(rowStyle(row)) }]));
  const groupStyles = {};
  const rowRoles = {};
  const roleStyles = {};
  const roleLabels = {};
  let leadExample;
  let normalExample;
  for (const member of members) {
    const style = styleByRow.get(member.sourceRow);
    const key = positionRankKey(member.position);
    const label = sheet["E" + member.sourceRow]?.v;
    if (key && typeof label === "string") roleLabels[key] = label;
    rowRoles[member.sourceRow] = key;
    roleStyles[key] ??= style;
    if (!isCommitteeGroup(member.position)) continue;
    const group = groupStyles[key] ??= { first: style };
    group.last = style;
    if (leaderFill(style?.cells.B, group.first === style)) {
      if (group.first === style) {
        member.originalLead = key;
        leadExample ??= style;
      }
    } else {
      group.normal ??= style;
      normalExample ??= style;
    }
  }
  return {
    styles, theme, header, first, leadExample, normalExample, roleLabels, groupStyles, rowRoles, roleStyles,
    print: Object.fromEntries(["printOptions", "pageMargins", "pageSetup"].map((tag) => {
      const node = source.getElementsByTagName(tag)[0];
      return [tag, Object.fromEntries([...(node?.attributes ?? [])].filter((item) => !item.namespaceURI).map(({ name, value }) => [name, value]))];
    })),
    rows: Object.fromEntries(members.map(({ sourceRow }) => [sourceRow, styleByRow.get(sourceRow)])),
    redStyles: formats.map((_, index) => index).filter((index) => leaderFill(index, false)).map(String),
    leaderStyles: formats.map((_, index) => index).filter((index) => leaderFill(index)).map(String),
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

let blankTemplate;

export async function writeRosterExport(XLSX, members, template, sheetName, book) {
  if (!template) {
    blankTemplate ??= fetch(new URL("./roster-export-default.json", import.meta.url)).then((response) => {
      if (!response.ok) throw new Error("Could not load the CCJP export layout. Try again.");
      return response.json();
    }).catch((error) => {
      blankTemplate = null;
      throw error;
    });
    template = await blankTemplate;
  }
  const first = template.first;
  const totals = first + members.length + 1;
  const printEnd = totals + 3;
  book.Workbook ??= {};
  book.Workbook.Names = [{ Name: "_xlnm.Print_Area", Sheet: 0, Ref: `CCJP!$A$1:$E$${printEnd}` }];
  const generated = XLSX.write(book, { bookType: "xlsx", type: "array" });
  const zip = XLSX.CFB.read(new Uint8Array(generated), { type: "array" });
  const styleDoc = parse(template.styles);
  const fills = styleDoc.getElementsByTagName("fills")[0];
  const formats = styleDoc.getElementsByTagName("cellXfs")[0];
  const styleNamespace = styleDoc.documentElement.namespaceURI;
  const addFill = (rgb) => {
    const fill = styleDoc.createElementNS(styleNamespace, "fill");
    const pattern = styleDoc.createElementNS(styleNamespace, "patternFill");
    const color = styleDoc.createElementNS(styleNamespace, "fgColor");
    pattern.setAttribute("patternType", "solid");
    color.setAttribute("rgb", rgb);
    pattern.append(color);
    fill.append(pattern);
    const index = String(fills.children.length);
    fills.append(fill);
    return index;
  };
  const redFillIndex = addFill("FFFFC6C6");
  const summaryFills = ["FFDCEEFF", "FFFCE4EC", "FFFFF2CC", "FFFFFFFF"].map(addFill);
  fills.setAttribute("count", fills.children.length);
  const recoloredStyles = new Map();
  const withFill = (index, fillId) => {
    const key = `${index}:${fillId}`;
    if (recoloredStyles.has(key)) return recoloredStyles.get(key);
    const style = (formats.children[Number(index || 0)] ?? formats.children[0]).cloneNode(true);
    style.setAttribute("fillId", fillId);
    style.setAttribute("applyFill", "1");
    const next = String(formats.children.length);
    formats.append(style);
    recoloredStyles.set(key, next);
    return next;
  };
  const fillOf = (index) => attr(formats.children[Number(index || 0)], "fillId") || "0";
  const merges = [...template.headerMerges];
  const rows = template.header.map(({ number, height, cells }) =>
    rowXml(number, height, [
      ...cells.map(([column, style, value]) => cell(column, number, value, style)),
      ...(number === first - 1 ? [cell("F", number, "SEMESTER"), cell("G", number, "JANTINA")] : []),
    ]));
  for (let i = 0; i < members.length;) {
    const head = members[i];
    const group = isCommitteeGroup(head.position);
    const groupKey = positionRankKey(head.position);
    const groupStyle = template.groupStyles?.[groupKey];
    let next = i + 1;
    while (group && next < members.length && positionRankKey(members[next].position) === groupKey) next++;
    if (next - i > 1) merges.push(`E${first + i}:E${first + next - 1}`);
    for (let index = i; index < next; index++) {
      const member = members[index];
      const saved = template?.rows[member.sourceRow];
      const leader = group && isBureauLead(member);
      const role = positionRankKey(member.position);
      const sameRole = saved && (template.rowRoles?.[member.sourceRow] ?? role) === role;
      const normal = groupStyle?.normal ?? template.normalExample;
      const style = sameRole ? saved : (group ? normal : template.roleStyles?.[role])
        ?? (role === "pengerusi" ? template.chairExample : null) ?? normal;
      const styles = { ...style?.cells };
      if (group) {
        if (groupStyle && leader) styles.E = groupStyle.first?.cells.E ?? styles.E;
        if (groupStyle && !leader && index === next - 1) styles.E = groupStyle.last?.cells.E ?? styles.E;
        for (const column of "ABCD") {
          const isRed = template.redStyles.includes(styles[column]);
          const keepsOriginalLeadFill = member.originalLead === role && template.leaderStyles?.includes(styles[column]);
          if (leader && !isRed && !keepsOriginalLeadFill) styles[column] = withFill(styles[column], redFillIndex);
          const wasOriginalLead = template.leaderStyles?.includes(styles[column]) && member.originalLead === role;
          if (!leader && (isRed || wasOriginalLead)) styles[column] = withFill(styles[column], fillOf(normal?.cells[column]));
        }
      }
      const roleLabel = template.roleLabels?.[role] ?? clean(member.position).replace(/^ketua\s+/i, "");
      const values = [index + 1, member.name, member.id, member.className, group && index !== i ? "" : roleLabel, member.semester, member.gender || memberGender(member)];
      rows.push(rowXml(first + index, style?.height ?? "", values.map((value, j) => cell("ABCDEFG"[j], first + index, value, styles["ABCDE"[j]]))));
    }
    i = next;
  }
  const counts = members.reduce((all, member) => {
    all[memberGender(member) || "unknown"]++;
    return all;
  }, { L: 0, P: 0, unknown: 0 });
  for (const [index, [label, count]] of [["Lelaki", counts.L], ["Perempuan", counts.P], ["Belum disahkan", counts.unknown], ["Jumlah", members.length]].entries()) {
    const labelStyle = withFill(template.normalExample?.cells.B, summaryFills[index]);
    const countStyle = withFill(template.normalExample?.cells.C, summaryFills[index]);
    rows.push(rowXml(totals + index, "20", [
      cell("B", totals + index, label, labelStyle),
      cell("C", totals + index, count, countStyle),
    ]));
  }
  const columns = template.columns;
  const hidden = ' hidden="1"';
  const print = {
    printOptions: { horizontalCentered: "1" },
    pageMargins: { left: "0.7", right: "0.7", top: "0.75", bottom: "0.75", header: "0", footer: "0" },
    pageSetup: { paperSize: "9", scale: "74", orientation: "portrait" },
  };
  const printXml = Object.entries(print).map(([tag, defaults]) =>
    `<${tag} ${Object.entries({ ...defaults, ...template.print?.[tag] }).map(([name, value]) => `${name}="${escape(value)}"`).join(" ")}/>`).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:G${totals + 3}"/><sheetViews><sheetView view="normal" showGridLines="0" topLeftCell="A1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${columns.map(({ min, max, width }) => `<col min="${min}" max="${max}" width="${width}" customWidth="1"/>`).join("")}<col min="6" max="7" width="12" customWidth="1"${hidden}/></cols><sheetData>${rows.join("")}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` : ""}${printXml}</worksheet>`;
  const replacePart = (part, value) => {
    const bytes = encoder.encode(value);
    const entry = XLSX.CFB.find(zip, "/" + part);
    if (entry) {
      entry.content = bytes;
      entry.size = bytes.length;
    } else {
      XLSX.CFB.utils.cfb_add(zip, part, bytes);
    }
  };
  replacePart(sheetPath, sheet);
  formats.setAttribute("count", formats.children.length);
  replacePart("xl/styles.xml", serializer.serializeToString(styleDoc));
  if (template?.theme) replacePart("xl/theme/theme1.xml", template.theme);
  const bytes = XLSX.CFB.write(zip, { fileType: "zip", type: "array", compression: true });
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (sheetName || "CCJP").replace(/[^\p{L}\p{N} -]/gu, "-") + " - formatted.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
