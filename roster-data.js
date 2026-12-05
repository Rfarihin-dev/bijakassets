export const keys = ["name", "id", "className", "semester", "position"];
export const clean = (value) => String(value ?? "").trim();
export const identity = (value) => clean(value).replace(/\s/g, "").toUpperCase();
export const roleKey = (value) => clean(value).replace(/\s*([/&])\s*/g, "$1").replace(/\s+/g, " ").toLowerCase();
const aliases = {
  number: /^(bil|no|number)$/,
  name: /^(nama|nama pelajar|name|student name)$/,
  id: /^(?:(?:no|nombor)\s*(?:pendaftaran|matrik)(?: pelajar)?|registration (?:no|number|id)|student id)$/,
  className: /^(kelas|class)$/,
  semester: /^(sem|semester)$/,
  position: /^(j kuasa|jawatankuasa|jawatan|position|committee|role)$/,
};

export function findHeader(grid) {
  for (let row = 0; row < Math.min(grid.length, 45); row++) {
    const columns = {};
    grid[row].forEach((value, column) => {
      const label = clean(value).toLowerCase().replace(/[./]+/g, " ").replace(/\s+/g, " ").trim();
      for (const [key, pattern] of Object.entries(aliases)) if (pattern.test(label)) columns[key] = column;
    });
    if (["name", "id", "className", "position"].every((key) => Number.isInteger(columns[key]))) return { row, columns };
  }
  return null;
}

export function suggestedSemester(className) {
  return clean(className).match(/^[A-Z]{2,6}([1-9])[A-Z]$/i)?.[1] ?? "";
}

export function readRoster(XLSX, sheet) {
  const range = XLSX.utils.decode_range(sheet["!ref"] ?? "A1");
  if (range.e.r > 10000 || range.e.c > 150) throw new Error("This worksheet exceeds the supported size.");
  const grid = XLSX.utils.sheet_to_json(sheet, {
    header: 1, range: { s: { r: 0, c: 0 }, e: range.e }, raw: false, defval: "", blankrows: true,
  });
  const header = findHeader(grid);
  if (!header) return null;
  const { row, columns } = header;
  const positions = new Map();
  for (const { s, e } of sheet["!merges"] ?? []) {
    if (s.c !== columns.position || e.c !== s.c || s.r <= row) continue;
    const role = clean(grid[s.r]?.[s.c]);
    for (let index = s.r; index <= Math.min(e.r, grid.length - 1); index++) positions.set(index, role);
  }
  const members = [];
  grid.slice(row + 1).forEach((cells, index) => {
    const rowIndex = row + 1 + index;
    const member = Object.fromEntries(keys.map((key) => [key, clean(cells[columns[key]])]));
    if (!member.name && !member.id) return;
    member.position ||= positions.get(rowIndex) ?? "";
    if (!member.name && !member.className && !member.position && !clean(cells[columns.number])
      && !isRegistration(member.id)) return;
    member.semester ||= suggestedSemester(member.className);
    member.sourceRow = rowIndex + 1;
    members.push(member);
  });
  return members;
}

export function positionOrder(members) {
  const found = new Map();
  for (const member of members) {
    const key = roleKey(member.position);
    if (key && !found.has(key)) found.set(key, member.position);
  }
  return [...found.values()];
}

export function sortedMembers(members, order) {
  const ranks = new Map(order.map((label, index) => [roleKey(label), index]));
  const collator = new Intl.Collator("ms-MY", { numeric: true, sensitivity: "base" });
  function rank(position) { return ranks.get(roleKey(position)) ?? (clean(position) ? order.length : order.length + 1); }
  return [...members].sort((a, b) => rank(a.position) - rank(b.position)
    || collator.compare(roleKey(a.position), roleKey(b.position))
    || collator.compare(a.name, b.name));
}

export function idCounts(members) {
  const counts = new Map();
  for (const { id } of members) {
    const key = identity(id);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function readUpdate(line) {
  const parts = line.split(line.includes("|") ? "|" : ",").map(clean);
  if (/^\d{1,3}[.)]?$/.test(parts[0]) && parts.length >= 5) parts.shift();
  const idIndex = parts.findIndex(isRegistration);
  if (idIndex > 1 || idIndex === -1) return null;
  const [id, className, ...tail] = parts.slice(idIndex);
  if (!className && !tail.some(Boolean) && idIndex === 0) return null;
  const semIndex = tail.findIndex((part) => /^(?:sem(?:ester)?\s*[:=]?\s*)\d{1,2}$/i.test(part) || /^\d{1,2}$/.test(part));
  const explicitSemester = semIndex === -1 ? "" : tail.splice(semIndex, 1)[0].match(/\d+$/)[0];
  return { id, name: idIndex === 1 ? parts[0] : "", className: className ?? "", semester: explicitSemester || suggestedSemester(className), position: tail.filter(Boolean).join(", ") };
}

function isRegistration(value) {
  const key = identity(value);
  return /^[A-Z0-9-]{4,28}$/.test(key) && /[A-Z]/.test(key) && /\d/.test(key);
}

export function proposeUpdates(text, members) {
  const byId = new Map();
  for (const member of members) {
    const id = identity(member.id);
    if (id) byId.set(id, [...(byId.get(id) ?? []), member]);
  }
  const lines = text.split(/\r?\n/).map((line, index) => ({ line: index + 1, update: clean(line) })).filter((entry) => entry.update);
  const parsed = lines.map(({ line, update }) => ({ line, parsed: readUpdate(update) }));
  const duplicates = idCounts(parsed.flatMap(({ parsed: update }) => update ? [update] : []));
  return parsed.map(({ line, parsed: update }) => {
    if (!update) return { line, error: "Could not read this update." };
    const id = identity(update.id);
    const matches = byId.get(id) ?? [];
    if (duplicates.get(id) > 1) return { line, error: "This registration number appears in more than one update." };
    if (matches.length !== 1) return { line, error: matches.length ? "This registration number matches multiple rows. Edit the right row directly." : "No matching registration number. Check the number or add the member manually." };
    const member = matches[0];
    const changes = keys.filter((key) => key !== "id" && update[key] && update[key] !== member[key])
      .map((key) => ({ key, before: member[key], after: update[key] }));
    return { line, member, changes };
  });
}

export function makeExport(XLSX, members) {
  const grid = [["BIL", "NAMA", "NOMBOR PENDAFTARAN", "KELAS", "J/KUASA", "SEMESTER"],
    ...members.map((member, i) => [i + 1, member.name, member.id, member.className, member.position, member.semester])];
  const sheet = XLSX.utils.aoa_to_sheet(grid);
  sheet["!cols"] = [7, 36, 25, 13, 36, 12].map((wch) => ({ wch }));
  sheet["!autofilter"] = { ref: sheet["!ref"] };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "CCJP");
  return book;
}
