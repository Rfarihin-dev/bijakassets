export const keys = ["name", "id", "className", "semester", "position"];
export const clean = (value) => String(value ?? "").trim();
export const identity = (value) => clean(value).replace(/\s/g, "").toUpperCase();
export const roleKey = (value) => clean(value).replace(/\s*([/&])\s*/g, "$1").replace(/\s+/g, " ").toLowerCase();
const leadershipOrder = ["Pengerusi", "Timbalan Pengerusi", "Setiausaha", "Penolong Setiausaha", "Bendahari", "Penolong Bendahari"];

export function positionRankKey(position) {
  const key = roleKey(position);
  if (key === "pengerusi/senator") return "pengerusi";
  if (key === "naib pengerusi" || key === "timbalan pengerusi/senator") return "timbalan pengerusi";
  return key;
}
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
    const key = positionRankKey(member.position);
    if (key && !found.has(key)) found.set(key, member.position);
  }
  const leaders = leadershipOrder.map((position) => {
    const key = positionRankKey(position);
    const label = found.get(key) ?? position;
    found.delete(key);
    return label;
  });
  return [...leaders, ...found.values()];
}

export function sortedMembers(members, order) {
  const ranks = new Map(order.map((label, index) => [positionRankKey(label), index]));
  const collator = new Intl.Collator("ms-MY", { numeric: true, sensitivity: "base" });
  function rank(position) { return ranks.get(positionRankKey(position)) ?? (clean(position) ? order.length : order.length + 1); }
  return [...members].sort((a, b) => rank(a.position) - rank(b.position)
    || collator.compare(positionRankKey(a.position), positionRankKey(b.position))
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
  if (!parts[0] || parts.length < 2) return null;
  const legacy = idIndex === 1 && parts.length >= 3;
  const target = legacy ? parts[1] : parts[0];
  const update = { id: isRegistration(target) ? target : "", target, name: legacy ? parts[0] : "", className: "", semester: "", position: "" };
  const position = [];
  for (const part of parts.slice(legacy ? 2 : 1).filter(Boolean)) {
    const named = part.match(/^(name|nama|class|kelas|sem(?:ester)?|position|jawatan)\s*[:=]\s*(.+)$/i);
    if (named) {
      const label = named[1].toLowerCase();
      const field = /^(name|nama)$/.test(label) ? "name" : /^(class|kelas)$/.test(label) ? "className" : label.startsWith("sem") ? "semester" : "position";
      if (field === "semester" && !/^\d{1,2}$/.test(named[2])) return null;
      update[field] = named[2];
    } else if (/^[A-Z]{2,6}[1-9][A-Z]$/i.test(part)) update.className = part.toUpperCase();
    else if (/^(?:sem(?:ester)?\s*)?\d{1,2}$/i.test(part)) update.semester = part.match(/\d+$/)[0];
    else position.push(part);
  }
  update.position ||= position.join(", ");
  return keys.some((key) => key !== "id" && update[key]) ? update : null;
}

function isRegistration(value) {
  const key = identity(value);
  return /^[A-Z0-9-]{4,28}$/.test(key) && /[A-Z]/.test(key) && /\d/.test(key)
    && !/^[A-Z]{2,6}[1-9][A-Z]$/.test(key);
}

export function proposeUpdates(text, members) {
  const byId = new Map();
  for (const member of members) {
    const id = identity(member.id);
    if (id) byId.set(id, [...(byId.get(id) ?? []), member]);
  }
  const lines = text.split(/\r?\n/).map((line, index) => ({ line: index + 1, update: clean(line) })).filter((entry) => entry.update);
  const parsed = lines.map(({ line, update }) => ({ line, parsed: readUpdate(update) }));
  const normalizedName = (value) => clean(value).normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
  const resolved = parsed.map(({ line, parsed: update }) => {
    if (!update) return { line, error: "Could not read this update." };
    const query = normalizedName(update.target);
    const exact = update.id ? [] : members.filter((m) => normalizedName(m.name) === query);
    const matches = update.id ? (byId.get(identity(update.id)) ?? []) : exact.length ? exact
      : members.filter((m) => normalizedName(m.name).startsWith(query + " "));
    if (matches.length !== 1) return { line, error: matches.length ? "Multiple members match. Use the No. Pendaftaran or edit the right row directly." : "No member matches. Check the name or No. Pendaftaran." };
    const member = matches[0];
    const changes = keys.filter((key) => key !== "id" && update[key] && update[key] !== member[key])
      .map((key) => ({ key, before: member[key], after: update[key] }));
    return { line, member, changes };
  });
  const counts = new Map();
  for (const { member } of resolved) if (member) counts.set(member, (counts.get(member) ?? 0) + 1);
  return resolved.map((entry) => counts.get(entry.member) > 1
    ? { line: entry.line, error: "More than one update matches this member. Combine the changes on one line." } : entry);
}

export function readPhotoText(text) {
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean);
  const updates = [];
  const members = [];
  for (const line of lines) {
    const id = line.match(/\b(?:\d{2}[A-Z]{3}\d{2}[A-Z]\d{3,5}|DEMO\d{3,})\b/i);
    if (!id) continue;
    const name = clean(line.slice(0, id.index).replace(/^\d{1,3}[.)]?\s+/, "").replace(/[|,;]+\s*$/, ""));
    const after = line.slice(id.index + id[0].length).replace(/^[\s|,;]+/, "");
    const cls = after.match(/^([A-Z]{2,6}[1-9][A-Z])\b/i);
    const className = cls?.[1].toUpperCase() ?? "";
    const position = clean(after.slice(cls?.[0].length ?? 0).replace(/^[\s|,;]+/, ""));
    if (className || position) updates.push([id[0], className, position].filter(Boolean).join(" | "));
    if (name) members.push({ name, id: id[0], className, semester: suggestedSemester(className), position });
  }
  return { updates, members };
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
