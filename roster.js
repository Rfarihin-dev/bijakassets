import { keys, clean, identity, positionRankKey, readRoster, positionOrder, sortedMembers, suggestedSemester, idCounts, proposeUpdates, makeExport, readPhotoText } from "./roster-data.js";
import { scanPhoto } from "./roster-scan.js";

const el = (id) => document.getElementById(id);
const labels = { name: "Name", id: "No. Pendaftaran", className: "Class", semester: "Semester", position: "Position / committee" };
const sample = [
  { name: "Member A", id: "DEMO001", className: "ABC3A", semester: "3", position: "Pengerusi / Senator" },
  { name: "Member B", id: "DEMO002", className: "ABC3B", semester: "3", position: "Setiausaha" },
  { name: "Member C", id: "DEMO003", className: "ABC2A", semester: "2", position: "Bendahari" },
];
let sheets = [];
let selected = null;
let proposals = [];
let dirty = false;
let importVersion = 0;
let xlsxReady;
let deleted = null;
const data = () => selected?.members ?? [];
const rowMembers = new WeakMap();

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

function renderRows(animate = false) {
  const query = clean(el("search").value).toLowerCase();
  const list = el("roster-rows");
  const motion = animate && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const previousTops = motion ? new Map([...list.rows].map((row) => [rowMembers.get(row), row.getBoundingClientRect().top])) : null;
  list.replaceChildren();
  for (const [index, member] of data().entries()) {
    if (query && ![member.name, member.id, member.position, member.className].some((value) => value.toLowerCase().includes(query))) continue;
    const tr = list.insertRow();
    rowMembers.set(tr, member);
    tr.setAttribute("role", "row");
    for (const key of keys) {
      const td = tr.insertCell();
      td.setAttribute("role", "cell");
      td.dataset.field = key;
      const fieldLabel = document.createElement("span");
      fieldLabel.className = "mobile-field-label";
      fieldLabel.setAttribute("aria-hidden", "true");
      fieldLabel.textContent = labels[key];
      const input = document.createElement(key === "name" || key === "position" ? "textarea" : "input");
      if (input.tagName === "TEXTAREA") input.rows = 2;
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
      if (key === "position") input.addEventListener("change", () => {
        const sorted = sortedMembers(data(), selected.order);
        if (sorted.every((record, index) => record === data()[index])) return;
        selected.members = sorted;
        renderRows(true);
        message("Roster reordered by position.");
      });
      td.append(fieldLabel, input);
      if (key === "name") {
        const rank = document.createElement("span");
        rank.className = "roster-rank";
        rank.textContent = index + 1;
        rank.setAttribute("aria-hidden", "true");
        td.append(rank);
      }
      if (key === "id") {
        const hint = document.createElement("small");
        hint.id = "duplicate-" + index;
        hint.textContent = "Repeated in this sheet";
        hint.hidden = true;
        td.append(hint);
      }
    }
    const actions = tr.insertCell();
    actions.setAttribute("role", "cell");
    actions.dataset.field = "action";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button remove-member";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", "Delete member, row " + (index + 1));
    remove.addEventListener("click", () => {
      const sourceIndex = data().indexOf(member);
      selected.members.splice(sourceIndex, 1);
      deleted = { sheet: selected, member, sourceIndex };
      el("undo-box").hidden = false;
      dirty = true;
      clearPreview();
      renderRows();
      el("undo-delete").focus();
    });
    actions.append(remove);
  }
  if (previousTops) {
    for (const row of list.rows) {
      const previous = previousTops.get(rowMembers.get(row));
      if (previous === undefined) continue;
      const distance = previous - row.getBoundingClientRect().top;
      if (distance) row.animate([{ transform: `translateY(${distance}px)` }, { transform: "translateY(0)" }], { duration: 280, easing: "cubic-bezier(.2,.75,.25,1)" });
    }
  }
  el("roster-empty").hidden = list.rows.length > 0;
  el("empty-title").textContent = selected ? (query ? "No matching members" : "This worksheet has no members") : "Open a CCJP roster to get started";
  el("empty-hint").textContent = selected ? (query ? "Try a different name or No. Pendaftaran." : "Add a member to start this list.") : "Choose an Excel file or try the fictional example.";
  showDuplicateFlags();
}

function selectSheet(index) {
  selected = sheets[index];
  el("search").value = "";
  el("updates").value = "";
  el("order").value = selected.order.join("\n");
  clearPreview();
  el("undo-box").hidden = deleted?.sheet !== selected;
  renderRows();
}

function loadSheets(next, label) {
  for (const sheet of next) sheet.members = sortedMembers(sheet.members, sheet.order);
  sheets = next;
  deleted = null;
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

function connectFilePicker(zone, button, input, onFile, onMultiple) {
  button.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files[0];
    input.value = "";
    if (file) onFile(file);
  });
  zone.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = button.disabled ? "none" : "copy";
    zone.classList.toggle("is-dragging", !button.disabled);
  });
  zone.addEventListener("dragleave", (event) => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove("is-dragging");
  });
  zone.addEventListener("drop", (event) => {
    const files = event.dataTransfer.files;
    if (!files.length) return;
    event.preventDefault();
    zone.classList.remove("is-dragging");
    if (button.disabled) return;
    if (files.length > 1) onMultiple();
    else onFile(files[0]);
  });
}

connectFilePicker(el("workbook-drop"), el("open-workbook"), el("workbook"), importWorkbook, () => message("Choose or drop one Excel workbook at a time.", true));
connectFilePicker(el("photo-drop"), el("open-photo"), el("roster-photo"), importPhoto, () => scanStatus("Choose or drop one photo at a time."));

async function importWorkbook(file) {
  if (!canReplace()) return;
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
    if (!next.length) throw new Error("No worksheet has the required name, No. Pendaftaran, class and position columns.");
    next.sort((a, b) => Number(/^ccjp\b/i.test(b.name)) - Number(/^ccjp\b/i.test(a.name)));
    loadSheets(next, file.name + " · opened locally");
    message("Workbook opened. Check semester suggestions from class codes before exporting.");
  } catch (error) {
    if (version === importVersion) message(error.message || "Could not read this workbook.", true);
  }
}

el("demo").addEventListener("click", () => {
  if (!canReplace()) return;
  ++importVersion;
  const members = sample.map((member) => ({ ...member }));
  loadSheets([{ name: "Fictional example", members, order: positionOrder(members) }], "Fictional roster · 3 members");
  el("updates").value = "Member C, Timbalan Pengerusi";
  message("Fictional data loaded. Preview the sample update to see the changes.");
});

el("sheet").addEventListener("change", () => {
  selectSheet(Number(el("sheet").value));
  message("Worksheet selected. Edits to other worksheets stay available until this tab closes.");
});
el("search").addEventListener("input", renderRows);
el("updates").addEventListener("input", clearPreview);
function previewUpdates() {
  proposals = proposeUpdates(el("updates").value, data());
  el("change-preview").hidden = !proposals.length;
  el("changes").replaceChildren(...proposals.map((proposal) => {
    const item = document.createElement("li");
    const details = proposal.error || (proposal.changes.length ? proposal.changes.map(({ key, before, after }) => labels[key] + ": " + (before || "blank") + " → " + after).join(" · ") : "No change.");
    item.textContent = "Line " + proposal.line + " · " + (proposal.member ? proposal.member.name + " · " : "") + details;
    return item;
  }));
  el("apply").disabled = !proposals.some((item) => item.changes?.length);
  if (!proposals.length) message("Paste an update first.", true);
}
el("preview-updates").addEventListener("click", previewUpdates);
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
  renderRows(true);
  message(count + (count === 1 ? " member updated." : " members updated.") + " Rows have been sorted by position."
    + (remaining.length ? " Unmatched updates are still in the input." : ""));
});
el("sort").addEventListener("click", () => {
  const customOrder = [...new Map(el("order").value.split(/\r?\n/).map(clean).filter(Boolean).map((label) => [positionRankKey(label), label])).values()];
  selected.order = customOrder.length ? customOrder : positionOrder(data());
  el("order").value = selected.order.join("\n");
  selected.members = sortedMembers(data(), selected.order);
  dirty = true;
  renderRows(true);
  message("Roster sorted by position.");
});
el("add").addEventListener("click", () => {
  selected.members.unshift(Object.fromEntries(keys.map((key) => [key, ""])));
  el("search").value = "";
  clearPreview();
  dirty = true;
  renderRows();
  el("roster-rows").querySelector('[data-key="name"]')?.focus();
});
el("undo-delete").addEventListener("click", () => {
  if (deleted?.sheet !== selected) return;
  selected.members.splice(Math.min(deleted.sourceIndex, data().length), 0, deleted.member);
  selected.members = sortedMembers(data(), selected.order);
  deleted = null;
  el("undo-box").hidden = true;
  clearPreview();
  renderRows();
  message("Member restored to the draft.");
  el("search").focus();
});

const fullTable = el("full-table");
el("table-view").addEventListener("click", () => {
  el("full-table-content").append(el("quick-updates"), el("roster-ledger"));
  fullTable.showModal();
  fullTable.scrollTop = 0;
  el("table-view").setAttribute("aria-expanded", "true");
  el("exit-table").focus();
});
el("exit-table").addEventListener("click", () => fullTable.close());
fullTable.addEventListener("close", () => {
  el("updates-home").append(el("quick-updates"));
  el("ledger-home").append(el("roster-ledger"));
  el("table-view").setAttribute("aria-expanded", "false");
  el("table-view").focus();
});

function scanStatus(text) {
  const status = el("scan-status");
  status.textContent = text;
  status.hidden = !text;
}

async function importPhoto(file) {
  el("open-photo").disabled = true;
  el("scan-review").hidden = true;
  el("scan-text").value = "";
  scanStatus("Preparing photo scanner…");
  try {
    const text = await scanPhoto(file, scanStatus);
    el("scan-text").value = text.trim();
    el("scan-review").hidden = false;
    scanStatus(text.trim() ? "Check spelling and registration numbers before continuing." : "No text found. Try a clear, straight photo with good lighting.");
  } catch (error) {
    scanStatus(error.message || "Could not read this photo.");
  } finally {
    el("open-photo").disabled = false;
  }
}

el("stage-photo-updates").addEventListener("click", () => {
  if (!selected) { scanStatus("Open an Excel roster first, or create a draft from this photo."); return; }
  const { updates } = readPhotoText(el("scan-text").value);
  if (!updates.length) { scanStatus("No update rows matched the expected No. Pendaftaran format. Correct the text and try again."); return; }
  el("updates").value = [el("updates").value.trim(), ...updates].filter(Boolean).join("\n");
  previewUpdates();
  scanStatus(updates.length + " scanned rows sent to the update preview. Check the preview before applying.");
});

el("create-photo-roster").addEventListener("click", () => {
  const { members } = readPhotoText(el("scan-text").value);
  if (!members.length) { scanStatus("No rows contained both a name and a recognizable No. Pendaftaran."); return; }
  if (!canReplace()) return;
  ++importVersion;
  loadSheets([{ name: "Scanned roster", members, order: positionOrder(members) }], "Draft from photo · " + members.length + " rows");
  dirty = true;
  message("Photo draft created. Compare names, numbers and positions with the original before exporting.");
});
el("download").addEventListener("click", async () => {
  if (data().some(({ name, id }) => !name || !id)) {
    message("Fill in each member’s name and No. Pendaftaran before exporting.", true);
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
