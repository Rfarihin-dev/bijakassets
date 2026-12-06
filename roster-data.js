export const keys = ["name", "id", "className", "semester", "position"];
export const clean = (value) => String(value ?? "").trim();
export const identity = (value) => clean(value).replace(/\s/g, "").toUpperCase();
export const roleKey = (value) => clean(value).replace(/\s*([/&])\s*/g, "$1").replace(/\s+/g, " ").toLowerCase();
const chairTitle = "Pengerusi / Senator";
const leadershipOrder = [chairTitle, "Timbalan Pengerusi", "Setiausaha", "Penolong Setiausaha", "Bendahari", "Penolong Bendahari"];
const committeeOrder = ["EXCO", "AJK", "Ahli"];
const roleWords = [
  "pengerusi", "senator", "timbalan", "setiausaha", "penolong", "bendahari",
  "exco", "ajk", "ahli", "ketua", "biro", "teknikal", "protokol", "publisiti",
  "multimedia", "logistik", "kebajikan", "akademik", "keusahawanan", "kewangan",
  "sukan", "kebudayaan", "dokumentasi", "keselamatan", "perhubungan",
];
const acronyms = new Set(["ajk", "ccjp", "exco", "ict", "it", "jk", "jpk", "mpp", "pr", "tmk", "vip"]);
const romanDigits = [[90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
const roleNumber = /^(.*\S)[\s-]+([1-9][0-9]?|(?=[xlcvi]+$)(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3}))$/i;

function toRoman(number) {
  let result = "";
  for (const [value, symbol] of romanDigits) {
    const count = Math.floor(number / value);
    result += symbol.repeat(count);
    number %= value;
  }
  return result;
}
const romanNumbers = new Map(Array.from({ length: 99 }, (_, index) => [toRoman(index + 1).toLowerCase(), index + 1]));

function isOneEditAway(word, candidate) {
  if (Math.abs(word.length - candidate.length) > 1) return false;
  if (word.length > candidate.length) return isOneEditAway(candidate, word);
  let index = 0;
  while (index < word.length && word[index] === candidate[index]) index++;
  if (word.length < candidate.length) return word.slice(index) === candidate.slice(index + 1);
  return word.slice(index + 1) === candidate.slice(index + 1)
    || (word[index] === candidate[index + 1] && word[index + 1] === candidate[index]
      && word.slice(index + 2) === candidate.slice(index + 2));
}

function correctRoleWord(word) {
  if (word.length < 3 || roleWords.includes(word) || acronyms.has(word) || romanNumbers.has(word)) return word;
  const matches = roleWords.filter((candidate) => isOneEditAway(word, candidate));
  return matches.length === 1 ? matches[0] : word;
}

export function compoundPositionMatches(value, knownPositions = []) {
  const key = roleKey(value).replace(/^ketua\s+/, "");
  const words = (text) => text.replace(/\bbiro\b|\bdan\b/g, " ")
    .match(/[\p{L}\p{M}\p{N}]+/gu)?.map(correctRoleWord).filter((word) => word !== "biro") ?? [];
  const query = words(key);
  if (!query.length) return [];
  const matches = new Map();
  for (const label of knownPositions) {
    const candidate = roleKey(label).replace(/^ketua\s+/, "");
    if (!/[&/,]|\bdan\b/.test(candidate)) continue;
    const tokens = words(candidate);
    if (query.length > tokens.length) continue;
    const remaining = [...tokens];
    let matched = true;
    for (const word of query) {
      let index = remaining.indexOf(word);
      if (index < 0 && word.length >= 4) {
        const near = remaining.map((token, index) => ({ token, index }))
          .filter(({ token }) => isOneEditAway(word, token));
        if (near.length === 1) index = near[0].index;
      }
      if (index < 0) { matched = false; break; }
      remaining.splice(index, 1);
    }
    if (!matched) continue;
    const title = formatPositionKey(candidate);
    if (candidate === key) return [title];
    const signature = [...tokens].sort().join(" ");
    if (!matches.has(signature)) matches.set(signature, title);
  }
  return [...matches.values()];
}

export function positionMatchError(value, knownPositions = []) {
  if (/^(?:pengerusi(?:[/&]senator)?|senator(?:[/&]pengerusi)?)$/.test(roleKey(value))) return "";
  const matches = compoundPositionMatches(value, knownPositions);
  return matches.length > 1
    ? "More than one position matches. Choose the full title: " + matches.join(" / ") + "."
    : "";
}

export function resolveExistingPosition(value, knownPositions) {
  const titles = [...new Map(knownPositions.filter(Boolean).map((title) =>
    [positionRankKey(title), normalizePosition(title)])).values()];
  const direct = titles.find((title) => positionRankKey(title) === positionRankKey(value));
  if (direct) return { position: direct };
  const error = positionMatchError(value, titles);
  if (error) return { error };
  const normalized = normalizePosition(value, titles);
  const match = titles.find((title) => positionRankKey(title) === positionRankKey(normalized));
  if (match) return { position: match };
  const numbered = positionRankKey(normalized).match(roleNumber);
  if (numbered) {
    const family = titles.find((title) => {
      const key = positionRankKey(title);
      return (key.match(roleNumber)?.[1] ?? key) === numbered[1];
    });
    if (family) {
      const base = roleKey(family).match(roleNumber)?.[1] ?? roleKey(family);
      return { position: formatPositionKey(base + " " + numbered[2]) };
    }
  }
  return {
    error: "No existing position matches. Choose a title from the Position options.",
  };
}

export function normalizePosition(value, knownPositions = []) {
  const original = roleKey(value).replace(/^timb\.?\s+/, "timbalan ");
  if (!original) return "";
  if (/^(?:pengerusi(?:[/&]senator)?|senator(?:[/&]pengerusi)?)$/.test(original)) return chairTitle;
  const compound = compoundPositionMatches(original, knownPositions);
  if (compound.length === 1) return (/^ketua\s+/.test(original) ? "Ketua " : "") + compound[0];
  const baseOf = (key) => key.match(roleNumber)?.[1] ?? key;
  const originalBase = baseOf(original);
  const knownBases = new Set(knownPositions.map((label) => baseOf(roleKey(label))).filter(Boolean));
  if (knownBases.has(originalBase)) return formatPositionKey(original);

  const key = original.replace(/[\p{L}\p{M}]+/gu, correctRoleWord);
  const base = baseOf(key);
  if (base.length >= 5 && !knownBases.has(base)) {
    const matches = [...knownBases].filter((candidate) => isOneEditAway(base, candidate));
    if (matches.length === 1) return formatPositionKey(matches[0] + key.slice(base.length));
    if (matches.length > 1) return formatPositionKey(original);
  }
  return formatPositionKey(key);
}

function formatPositionKey(key) {
  if (/^(?:pengerusi(?:[/&]senator)?|senator(?:[/&]pengerusi)?)$/.test(key)) return chairTitle;
  return key.split(/([/&])/).map((part) => part === "/" || part === "&" ? ` ${part} ` : formatPositionTitle(part)).join("");
}

function formatPositionTitle(key) {
  const numbered = key.match(roleNumber);
  const base = numbered ? numbered[1] : key;
  const title = base.replace(/\p{L}[\p{L}\p{M}]*/gu, (word) => acronyms.has(word) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1));
  if (!numbered) return title;
  const suffix = /^\d/.test(numbered[2]) ? toRoman(Number(numbered[2])) : numbered[2].toUpperCase();
  return `${title} ${suffix}`;
}

export function positionRankKey(position) {
  return roleKey(normalizePosition(position)).replace(/^naib pengerusi\b/, "timbalan pengerusi")
    .replace(/^ketua (?=biro\b)/, "")
    .replace(/^(?:naib|timbalan|pembantu) (setiausaha|bendahari)\b/, "penolong $1")
    .replace(/(pengerusi(?: [xlcvi]+)?)\/senator\b/g, "$1");
}

function positionGroup(key) {
  const numbered = key.match(roleNumber);
  const base = numbered?.[1] ?? key;
  const family = base.match(/^(?:exco|ajk|ahli)(?=$| )/)?.[0] ?? base;
  return { base, family, number: romanNumbers.get(numbered?.[2]) ?? 0 };
}
const aliases = {
  number: /^(bil|no|number)$/,
  name: /^(nama|nama pelajar|name|student name)$/,
  id: /^(?:(?:no|nombor)\s*(?:pendaftaran|matrik)(?: pelajar)?|registration (?:no|number|id)|student id)$/,
  className: /^(kelas|class)$/,
  semester: /^(sem|semester)$/,
  gender: /^(jantina|gender|sex)$/,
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
    if (/^(?:lelaki|perempuan|belum disahkan|jumlah)$/i.test(member.name) && !member.className && !member.position && !clean(cells[columns.number])) return;
    member.position ||= positions.get(rowIndex) ?? "";
    member.position = normalizePosition(member.position);
    if (!member.name && !member.className && !member.position && !clean(cells[columns.number])
      && !isRegistration(member.id)) return;
    member.semester ||= suggestedSemester(member.className);
    member.gender = readGender(cells[columns.gender]);
    member.sourceRow = rowIndex + 1;
    members.push(member);
  });
  return members;
}

export function readGender(value) {
  const label = clean(value).toLowerCase();
  if (label === "?") return "?";
  if (/^(l|m|lelaki|male)$/.test(label)) return "L";
  if (/^(p|f|perempuan|female|wanita)$/.test(label)) return "P";
  return "";
}

export function memberGender({ name, gender }) {
  if (gender) return gender === "?" ? "" : gender;
  const text = clean(name).normalize("NFKC").toLowerCase();
  const male = /\p{L}\s+(?:bin|a\s*[/.-]\s*l|al)\s+\p{L}/u.test(text);
  const female = /\p{L}\s+(?:binti|bt\.?|a\s*[/.-]\s*p|ap)\s+\p{L}/u.test(text);
  return male === female ? "" : male ? "L" : "P";
}

export function positionOrder(members) {
  const found = new Map();
  for (const member of members) {
    const key = positionRankKey(member.position);
    const { base, family } = positionGroup(key);
    if (key && !found.has(family) && base === family) {
      found.set(family, key === base ? normalizePosition(member.position) : normalizePosition(base));
    }
  }
  const leaders = leadershipOrder.map((position) => {
    const key = positionRankKey(position);
    const label = found.get(key) ?? position;
    found.delete(key);
    return label;
  });
  const committees = committeeOrder.map((position) => {
    const key = positionRankKey(position);
    const label = found.get(key) ?? position;
    found.delete(key);
    return label;
  });
  return [...leaders, ...found.values(), ...committees];
}

export function sortedMembers(members, order) {
  const ranks = new Map(order.map((label, index) => [positionRankKey(label), index]));
  const collator = new Intl.Collator("ms-MY", { numeric: true, sensitivity: "base" });
  const ranked = members.map((member) => {
    const key = positionRankKey(member.position);
    const { base, family, number } = positionGroup(key);
    const priority = base === "pengerusi" ? 0 : base === "timbalan pengerusi" ? 1 : 2;
    const rank = ranks.get(key) ?? ranks.get(base) ?? ranks.get(family) ?? (key ? order.length : order.length + 1);
    return { member, rank, priority, base, number };
  });
  return ranked.sort((a, b) => a.priority - b.priority
    || (a.priority === 2 ? a.rank - b.rank : 0) || collator.compare(a.base, b.base) || a.number - b.number
    || (isCommitteeGroup(a.base) ? Number(isBureauLead(b.member)) - Number(isBureauLead(a.member))
      || (a.member.sourceRow ?? Infinity) - (b.member.sourceRow ?? Infinity) : 0)
    || collator.compare(a.member.name, b.member.name)).map(({ member }) => member);
}

const executivePositions = new Set(leadershipOrder.map(positionRankKey));

export function isCommitteeGroup(position) {
  const { base, family } = positionGroup(positionRankKey(position));
  return Boolean(base) && !/^(?:ahli|exco|ajk)$/.test(family) && !executivePositions.has(base);
}

export function isBureauLead(member) {
  if (member.leaderFor !== undefined) return member.leaderFor === positionRankKey(member.position);
  return member.originalLead === positionRankKey(member.position);
}

export function idCounts(members) {
  const counts = new Map();
  for (const { id } of members) {
    const key = identity(id);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function readUpdate(line, knownPositions) {
  const parts = line.split(line.includes("|") ? "|" : ",").map(clean);
  if (/^\d{1,3}[.)]?$/.test(parts[0]) && parts.length >= 5) parts.shift();
  const idIndex = parts.findIndex(isRegistration);
  if (!parts[0]) return null;
  const legacy = idIndex === 1 && parts.length >= 3;
  const target = legacy ? parts[1] : parts[0];
  const update = { target, name: legacy ? parts[0] : "", className: "", semester: "", position: "" };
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
  if (update.position && knownPositions) {
    const resolved = resolveExistingPosition(update.position, knownPositions);
    update.error = resolved.error;
    update.position = resolved.position || "";
  } else update.position = normalizePosition(update.position);
  return update;
}

function isRegistration(value) {
  const key = identity(value);
  return /^[A-Z0-9-]{4,28}$/.test(key) && /[A-Z]/.test(key) && /\d/.test(key)
    && !/^[A-Z]{2,6}[1-9][A-Z]$/.test(key);
}

export function createMemberMatcher(members) {
  const normalizedName = (value) => clean(value).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const byId = new Map();
  for (const member of members) {
    const id = identity(member.id);
    if (id) byId.set(id, [...(byId.get(id) ?? []), member]);
  }
  const names = members.map((member) => ({ member, name: ` ${normalizedName(member.name)} ` }));
  return (target) => {
    const id = identity(target);
    const byRegistration = byId.has(id) || isRegistration(target);
    const query = normalizedName(target);
    const matches = byRegistration ? (byId.get(id) ?? [])
      : names.filter(({ name }) => query && name.includes(` ${query} `)).map(({ member }) => member);
    if (matches.length > 1) return { ambiguous: true, error: byRegistration
      ? "Multiple members share this No. Pendaftaran. Enter the full name or edit the right row directly."
      : `${matches.length} members match “${target}”. Enter a fuller name or use the No. Pendaftaran.` };
    if (!matches.length) return { error: "No member matches. Check the name or No. Pendaftaran." };
    return { member: matches[0] };
  };
}

export function proposeUpdates(text, members, order = []) {
  const matchMember = createMemberMatcher(members);
  const knownPositions = [...order, ...members.map(({ position }) => position)];
  const lines = text.split(/\r?\n/).map((line, index) => ({ line: index + 1, update: clean(line) })).filter((entry) => entry.update);
  const parsed = lines.map(({ line, update }) => ({ line, parsed: readUpdate(update, knownPositions) }));
  const resolved = parsed.map(({ line, parsed: update }) => {
    if (!update) return { line, error: "Could not read this update." };
    if (update.error) return { line, error: update.error };
    const { member, error } = matchMember(update.target);
    if (!member) return { line, error };
    const fields = keys.filter((key) => key !== "id" && update[key]);
    if (!fields.length) return { line, error: "Enter what to change after the member name or No. Pendaftaran." };
    const changes = fields.filter((key) => update[key] !== member[key])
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
    const remainder = after.slice(cls?.[0].length ?? 0);
    const semesterField = /\bsem(?:ester)?\s*[:=]\s*(\d{1,2})\b/i;
    const semester = remainder.match(semesterField)?.[1] ?? "";
    const position = normalizePosition(remainder.replace(semesterField, "").replace(/^[\s|,;]+|[\s|,;]+$/g, ""));
    const fields = [["nama", name], ["kelas", className], ["sem", semester], ["jawatan", position]];
    const draft = fields.filter(([, value]) => value).map(([key, value]) => `${key}=${value.replace(/\|/g, " ")}`);
    if (draft.length) updates.push([id[0], ...draft].join(" | "));
    if (name) members.push({ name, id: id[0], className, semester: semester || suggestedSemester(className), position });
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
