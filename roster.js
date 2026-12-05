import { keys, clean, identity, roleKey, readRoster, positionOrder, sortedMembers, suggestedSemester, idCounts, proposeUpdates, makeExport } from "./roster-data.js";

const el = (id) => document.getElementById(id);
const labels = { name: "Name", id: "Registration number", className: "Class", semester: "Semester", position: "Position / committee" };
const sample = [
  { name: "Member A", id: "DEMO001", className: "ABC3A", semester: "3", position: "Pengerusi / Senator" },
  { name: "Member B", id: "DEMO002", className: "ABC3B", semester: "3", position: "Bendahari" },
  { name: "Member C", id: "DEMO003", className: "ABC2A", semester: "2", position: "Setiausaha" },
];
let sheets = [];
let selected = null;
let proposals = [];
let dirty = false;
let importVersion = 0;
let xlsxReady;
const data = () => selected?.members ?? [];

function getXLSX() {
  if (globalThis.XLSX) return Promise.resolve(globalThis.XLSX);
  if (!xlsxReady) {
    xlsxReady = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "vendor/xlsx.mini.min.js";
      script.onload = () => globalThis.XLSX ? resolve(globalThis.XLSX) : reject(new Error("Excel reader did not load."));
      script.onerror = () => reject(new Error("Excel reader did not load."));
      document.head.append(script);
    }).catch((error) => { xlsxReady = null; throw error; });
  }
  return xlsxReady;
}

function message(text, error = false) {
  const node = el("roster-message");
  node.textContent = text;
  node.hidden = !text;
  node.dataset.error = error;
}

function clearPreview() {
  proposals = [];
  el("change-preview").hidden = true;
}

function renderStats() {
  const members = data();
  const duplicates = [...idCounts(members).values()].filter((count) => count > 1).length;
  el("roster-count").textContent = selected
    ? members.length + (members.length === 1 ? " member" : " members") + (duplicates ? " · " + duplicates + " repeated registration " + (duplicates === 1 ? "number" : "numbers") : "")
    : "No workbook open";
  el("download").disabled = !members.length;
  el("roster-tools").hidden = !selected;
  el("roster-footer").hidden = !selected;
  el("updates").disabled = !selected;
  el("preview-updates").disabled = !selected;
}

function showDuplicateFlags() {
  const counts = idCounts(data());
  for (const tr of el("roster-rows").rows) {
    const input = tr.querySelector('[data-key="id"]');
    const duplicate = counts.get(identity(input.value)) > 1;
    tr.classList.toggle("duplicate", duplicate);
    tr.querySelector("small").hidden = !duplicate;
    if (duplicate) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", tr.querySelector("small").id);
    } else {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    }
  }
  renderStats();
}

function renderRows() {
  const query = clean(el("search").value).toLowerCase();
  const members = data().filter((member) => !query || [member.name, member.id, member.position, member.className].some((value) => value.toLowerCase().includes(query)));
  const list = el("roster-rows");
  list.replaceChildren();
  for (const [index, member] of members.entries()) {
    const tr = list.insertRow();
    for (const key of keys) {
      const td = tr.insertCell();
      const input = document.createElement("input");
      input.value = member[key];
      input.maxLength = 180;
      input.spellcheck = false;
      input.dataset.key = key;
      input.setAttribute("aria-label", labels[key] + ", row " + (index + 1));
      if (key === "semester") input.inputMode = "numeric";
      input.addEventListener("input", () => {
        member[key] = clean(input.value);
        if (key === "className") {
          const guess = suggestedSemester(member.className);
          if (guess && !member.semester) {
            member.semester = guess;
            tr.querySelector('[data-key="semester"]').value = guess;
          }
        }
        dirty = true;
        clearPreview();
        if (key === "id") showDuplicateFlags();
      });
      td.append(input);
      if (key === "id") {
        const hint = document.createElement("small");
        hint.id = "duplicate-" + index;
        hint.textContent = "Repeated in this sheet";
        hint.hidden = true;
        td.append(hint);
      }
    }
  }
  el("roster-empty").hidden = members.length > 0;
  el("empty-title").textContent = selected ? (query ? "No matching members" : "This worksheet has no members") : "Open a CCJP roster to get started";
  el("empty-hint").textContent = selected ? (query ? "Try a different name or registration number." : "Add a member to start this list.") : "Choose an Excel file or try the fictional example.";
  showDuplicateFlags();
}

function selectSheet(index) {
  selected = sheets[index];
  el("search").value = "";
  el("updates").value = "";
  el("order").value = selected.order.join("\n");
  clearPreview();
  renderRows();
}

function loadSheets(next, label) {
  sheets = next;
  dirty = false;
  const picker = el("sheet");
  picker.replaceChildren(...sheets.map(({ name }, index) => new Option(name, String(index))));
  el("sheet-control").hidden = sheets.length < 2;
  selectSheet(0);
  el("file-state").textContent = label;
}

function canReplace() {
  return !dirty || window.confirm("Open a new roster? Export your changes first if you want to keep them.");
}

el("workbook").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file || !canReplace()) return;
  const version = ++importVersion;
  if (!/\.xlsx$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
    message("Choose an .xlsx file under 8 MB.", true);
    return;
  }
  message("Reading workbook…");
  try {
    const XLSX = await getXLSX();
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellFormula: false, cellHTML: false });
    const next = [];
    for (const name of workbook.SheetNames) {
      const members = readRoster(XLSX, workbook.Sheets[name]);
      if (members) next.push({ name, members, order: positionOrder(members) });
    }
    if (version !== importVersion) return;
    if (!next.length) throw new Error("No worksheet has the required name, registration, class and position columns.");
    next.sort((a, b) => Number(/^ccjp\b/i.test(b.name)) - Number(/^ccjp\b/i.test(a.name)));
    loadSheets(next, file.name + " · opened locally");
    message("Workbook opened. Check semester suggestions from class codes before exporting.");
  } catch (error) {
    if (version === importVersion) message(error.message || "Could not read this workbook.", true);
  }
});

el("demo").addEventListener("click", () => {
  if (!canReplace()) return;
  ++importVersion;
  const members = sample.map((member) => ({ ...member }));
  loadSheets([{ name: "Fictional example", members, order: ["Pengerusi / Senator", "Setiausaha", "Bendahari"] }], "Fictional roster · 3 members");
  el("updates").value = "DEMO002, ABC4B, Setiausaha";
  message("Fictional data loaded. Preview the sample update to see the changes.");
});

el("sheet").addEventListener("change", () => {
  selectSheet(Number(el("sheet").value));
  message("Worksheet selected. Edits to other worksheets stay available until this tab closes.");
});
el("search").addEventListener("input", renderRows);
el("updates").addEventListener("input", clearPreview);
el("preview-updates").addEventListener("click", () => {
  proposals = proposeUpdates(el("updates").value, data());
  el("change-preview").hidden = !proposals.length;
  el("changes").replaceChildren(...proposals.map((proposal) => {
    const item = document.createElement("li");
    const details = proposal.error || (proposal.changes.length ? proposal.changes.map(({ key, before, after }) => labels[key] + ": " + (before || "blank") + " → " + after).join(" · ") : "No change.");
    item.textContent = "Line " + proposal.line + " · " + details;
    return item;
  }));
  el("apply").disabled = !proposals.some((item) => item.changes?.length);
  if (!proposals.length) message("Paste an update first.", true);
});
el("apply").addEventListener("click", () => {
  let count = 0;
  for (const { member, changes } of proposals) {
    if (!changes?.length) continue;
    changes.forEach(({ key, after }) => { member[key] = after; });
    count++;
  }
  if (!count) return;
  const unresolved = new Set(proposals.filter(({ error }) => error).map(({ line }) => line));
  const remaining = el("updates").value.split(/\r?\n/).filter((_, index) => unresolved.has(index + 1));
  clearPreview();
  el("updates").value = remaining.join("\n");
  selected.members = sortedMembers(data(), selected.order);
  dirty = true;
  renderRows();
  message(count + (count === 1 ? " member updated." : " members updated.") + " Rows have been sorted by position."
    + (remaining.length ? " Unmatched updates are still in the input." : ""));
});
el("sort").addEventListener("click", () => {
  selected.order = [...new Map(el("order").value.split(/\r?\n/).map(clean).filter(Boolean).map((label) => [roleKey(label), label])).values()];
  selected.members = sortedMembers(data(), selected.order);
  dirty = true;
  renderRows();
  message("Roster sorted by position.");
});
el("add").addEventListener("click", () => {
  selected.members.unshift(Object.fromEntries(keys.map((key) => [key, ""])));
  el("search").value = "";
  clearPreview();
  dirty = true;
  renderRows();
  el("roster-rows").querySelector("input")?.focus();
});
el("download").addEventListener("click", async () => {
  if (data().some(({ name, id }) => !name || !id)) {
    message("Fill in each member’s name and registration number before exporting.", true);
    return;
  }
  const members = sortedMembers(data(), selected.order);
  try {
    const XLSX = await getXLSX();
    XLSX.writeFile(makeExport(XLSX, members), "ccjp-roster-updated.xlsx", { compression: true });
    message(members.length + " members exported. Compare the new workbook against your source.");
  } catch (error) {
    message(error.message || "Could not export the workbook.", true);
  }
});
