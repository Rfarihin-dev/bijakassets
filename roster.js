import { keys, clean, identity, normalizePosition, positionRankKey, readRoster, positionOrder, sortedMembers, suggestedSemester, idCounts, createMemberMatcher, readUpdate, proposeUpdates, makeExport, readPhotoText } from "./roster-data.js";
import { scanPhoto } from "./roster-scan.js";
import { memberGender, isCommitteeGroup, isBureauLead, resolveExistingPosition } from "./roster-data.js";
import { readExportTemplate, writeRosterExport } from "./roster-template.js";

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
let previewSource = null;
let assistPending = false;
const dirtySheets = new Map();
let importVersion = 0;
let xlsxReady;
let deletionBySheet = new WeakMap();
const selectedMembers = new Set();
const data = () => selected?.members ?? [];
const draftKey = "bijakassets-roster-draft-v1";
let draftLabel = "";
let historyGuardActive = Boolean(history.state?.rosterGuard);

function confirmLeaving(event) {
  event.preventDefault();
  event.returnValue = true;
}

function hasOpenRoster() {
  return Boolean(selected) || el("scan-text").dataset.edited === "true";
}

function saveDraft() {
  try {
    if (hasOpenRoster()) {
      const draft = {
        sheets, label: draftLabel, index: sheets.indexOf(selected),
        dirty: sheets.map((sheet) => dirtySheets.has(sheet)),
        inputs: ["updates", "assist-target", "assist-message", "scan-text"].map((id) => [id, el(id).value, el(id).dataset.edited]),
      };
      try {
        sessionStorage.setItem(draftKey, JSON.stringify(draft));
      } catch {
        sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, sheets: sheets.map(({ template, ...sheet }) => sheet) }));
      }
    } else sessionStorage.removeItem(draftKey);
  } catch {
    // The browser may disable session storage. The navigation guard still works.
  }
}

function syncLeaveWarning() {
  if (hasOpenRoster()) {
    window.addEventListener("beforeunload", confirmLeaving);
    if (!history.state?.rosterGuard) history.pushState({ ...history.state, rosterGuard: true }, "");
    historyGuardActive = true;
  }
  else window.removeEventListener("beforeunload", confirmLeaving);
  saveDraft();
}

window.addEventListener("popstate", (event) => {
  if (event.state?.rosterGuard) {
    historyGuardActive = true;
    return;
  }
  if (!historyGuardActive) return;
  if (hasOpenRoster() && !window.confirm("Leave this roster? Export Excel before leaving if you want to keep a copy.")) {
    history.pushState({ ...history.state, rosterGuard: true }, "");
    return;
  }
  window.removeEventListener("beforeunload", confirmLeaving);
  historyGuardActive = false;
  history.back();
});

function markDirty() {
  dirtySheets.set(selected, Symbol());
  syncLeaveWarning();
}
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
  previewSource = null;
  el("change-preview").hidden = true;
}

function renderStats() {
  const members = data();
  const missingGender = members.filter((member) => !memberGender(member)).length;
  const genderWarning = el("gender-warning");
  genderWarning.hidden = missingGender === 0;
  const warningText = missingGender === 1 ? "1 member needs a Jantina value." : `${missingGender} members need a Jantina value.`;
  if (missingGender && genderWarning.textContent !== warningText) genderWarning.textContent = warningText;
  const duplicates = [...idCounts(members).values()].filter((count) => count > 1).length;
  el("roster-count").textContent = selected
    ? members.length + (members.length === 1 ? " member" : " members") + (duplicates ? " · " + duplicates + " repeated registration " + (duplicates === 1 ? "number" : "numbers") : "")
    : "No workbook open";
  el("download").disabled = !members.length;
  el("roster-tools").hidden = !selected;
  el("roster-footer").hidden = !selected;
  el("updates").disabled = !selected;
  el("preview-updates").disabled = !selected;
  el("assist-start").hidden = Boolean(selected);
  el("assist-submit").disabled = !selected || assistPending;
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

function reorderRows(sorted, changedMembers) {
  const previous = new Map(data().map((member, index) => [member, index + 1]));
  const movements = new Map();
  sorted.forEach((member, index) => {
    const from = previous.get(member);
    if (from !== index + 1 && (!changedMembers || changedMembers.has(member))) {
      movements.set(member, { from, to: index + 1 });
    }
  });
  selected.members = sorted;
  renderRows(movements);
}

function updatePositionOptions() {
  const positions = [...new Set([
    ...(selected?.order ?? positionOrder([])),
    "Timbalan Pengerusi I",
    "Timbalan Pengerusi II",
    ...data().map(({ position }) => position),
  ].map((position) => normalizePosition(position)).filter(Boolean))];
  el("position-options").replaceChildren(...positions.map((position) => {
    const option = document.createElement("option");
    option.value = position;
    return option;
  }));
}

function renderBureauLeaders() {
  const groups = new Map();
  data().forEach((member, index) => {
    if (!isCommitteeGroup(member.position)) return;
    const key = positionRankKey(member.position);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ member, index });
  });
  el("bureau-leaders").hidden = groups.size === 0;
  el("bureau-leader-options").replaceChildren(...[...groups].map(([key, entries], index) => {
    const field = document.createElement("div");
    const label = document.createElement("label");
    const picker = document.createElement("select");
    picker.id = "bureau-leader-" + index;
    picker.dataset.committee = key;
    label.htmlFor = picker.id;
    label.textContent = entries[0].member.position.replace(/^ketua\s+/i, "");
    picker.append(new Option("No leader selected", ""));
    for (const { member, index } of entries) {
      picker.append(new Option(member.name + " · " + member.id, String(index)));
    }
    const leader = entries.find(({ member }) => isBureauLead(member));
    picker.value = leader ? String(leader.index) : "";
    picker.addEventListener("change", () => {
      const chosen = picker.value === "" ? null : data()[Number(picker.value)];
      for (const { member } of entries) member.leaderFor = member === chosen ? key : null;
      markDirty();
      reorderRows(sortedMembers(data(), selected.order), new Set(chosen ? [chosen] : []));
      message(chosen ? "Bureau leader updated. Excel will highlight your selection." : "Bureau leader cleared.");
    });
    field.append(label, picker);
    return field;
  }));
}

function renderRows(movements) {
  updatePositionOptions();
  const query = clean(el("search").value).toLowerCase();
  const list = el("roster-rows");
  const motion = movements instanceof Map && !matchMedia("(prefers-reduced-motion: reduce)").matches;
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
      const input = document.createElement(key === "name" ? "textarea" : "input");
      if (input.tagName === "TEXTAREA") input.rows = 2;
      input.value = member[key];
      input.maxLength = 180;
      input.spellcheck = false;
      input.dataset.key = key;
      input.setAttribute("aria-label", labels[key] + ", row " + (index + 1));
      if (key === "position") {
        input.setAttribute("list", "position-options");
        input.placeholder = "Choose or type a position";
      }
      if (key === "semester") input.inputMode = "numeric";
      input.addEventListener("input", () => {
        if (key !== "position") member[key] = clean(input.value);
        if (key === "className") {
          const guess = suggestedSemester(member.className);
          if (guess && !member.semester) {
            member.semester = guess;
            tr.querySelector('[data-key="semester"]').value = guess;
          }
        }
        markDirty();
        clearPreview();
        if (key === "id") showDuplicateFlags();
      });
      let previousPosition = member.position;
      if (key === "position") input.addEventListener("change", () => {
        const knownPositions = [...selected.order, previousPosition, ...data().filter((record) => record !== member).map(({ position }) => position)];
        const { position, error } = resolveExistingPosition(input.value, knownPositions);
        if (error) {
          member.position = previousPosition;
          input.value = previousPosition;
          markDirty();
          message(error, true);
          return;
        }
        member.position = position;
        previousPosition = member.position;
        input.value = member.position;
        updatePositionOptions();
        renderBureauLeaders();
        markDirty();
        const sorted = sortedMembers(data(), selected.order);
        if (sorted.every((record, index) => record === data()[index])) return;
        reorderRows(sorted, new Set([member]));
        message("Roster reordered by position.");
      });
      td.append(fieldLabel, input);
      if (key === "name") {
        const rank = document.createElement("span");
        rank.className = "roster-rank";
        rank.textContent = index + 1;
        rank.setAttribute("aria-hidden", "true");
        td.append(rank);
        const gender = document.createElement("select");
        gender.className = "member-gender";
        gender.setAttribute("aria-label", `Jantina, row ${index + 1}`);
        gender.append(new Option("⚠ Set jantina", ""), new Option("Lelaki", "L"), new Option("Perempuan", "P"));
        const updateGender = () => {
          gender.value = memberGender(member);
          gender.toggleAttribute("data-missing", !gender.value);
        };
        updateGender();
        input.addEventListener("input", () => {
          updateGender();
          renderStats();
        });
        gender.addEventListener("change", () => {
          member.gender = gender.value || "?";
          markDirty();
          updateGender();
          renderStats();
        });
        td.append(gender);
        const movement = movements instanceof Map ? movements.get(member) : undefined;
        if (movement) {
          const up = movement.to < movement.from;
          const marker = document.createElement("span");
          marker.className = "rank-movement";
          marker.dataset.direction = up ? "up" : "down";
          marker.textContent = `${up ? "↑" : "↓"} #${movement.from} → #${movement.to}`;
          marker.setAttribute("aria-label", `Moved ${up ? "up" : "down"} from position ${movement.from} to ${movement.to}`);
          tr.dataset.moved = marker.dataset.direction;
          td.append(marker);
        }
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
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "member-checkbox";
    checkbox.setAttribute("aria-label", `Select member, row ${index + 1}`);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedMembers.add(member);
      else selectedMembers.delete(member);
      renderSelection();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button remove-member";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", "Delete member, row " + (index + 1));
    remove.addEventListener("click", () => removeMembers(new Set([member])));
    actions.append(checkbox, remove);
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
  renderSelection();
  renderBureauLeaders();
}

function renderSelection() {
  const rows = [...el("roster-rows").rows];
  let visibleCount = 0;
  for (const row of rows) {
    const checked = selectedMembers.has(rowMembers.get(row));
    row.querySelector(".member-checkbox").checked = checked;
    row.toggleAttribute("data-selected", checked);
    if (checked) visibleCount++;
  }
  const selectAll = el("select-visible");
  const count = selectedMembers.size;
  const hiddenCount = count - visibleCount;
  selectAll.disabled = !rows.length;
  selectAll.checked = rows.length > 0 && visibleCount === rows.length;
  selectAll.indeterminate = visibleCount > 0 && !selectAll.checked;
  el("select-visible-label").textContent = clean(el("search").value) ? "Select all results" : "Select all members";
  el("selection-count").textContent = `${count} selected${hiddenCount ? ` (${hiddenCount} outside search)` : ""}`;
  el("clear-selection").hidden = !count;
  el("delete-selected").disabled = !count;
}

function removeMembers(members) {
  const removed = [];
  selected.members = data().filter((member, index) => {
    if (!members.has(member)) return true;
    removed.push({ member, index });
    selectedMembers.delete(member);
    return false;
  });
  deletionBySheet.set(selected, removed);
  renderUndo();
  markDirty();
  clearPreview();
  renderRows();
  el("undo-delete").focus();
}

function renderUndo() {
  const count = deletionBySheet.get(selected)?.length ?? 0;
  el("undo-description").textContent = count === 1 ? "1 member removed from this draft." : `${count} members removed from this draft.`;
  el("undo-box").hidden = !count;
}

function selectSheet(index) {
  selected = sheets[index];
  selectedMembers.clear();
  el("search").value = "";
  el("updates").value = "";
  el("assist-target").value = "";
  el("assist-message").value = "";
  delete el("updates").dataset.edited;
  delete el("assist-message").dataset.edited;
  delete el("assist-target").dataset.edited;
  el("assist-status").textContent = "";
  setMatchStatus(el("update-target-status"), "");
  setMatchStatus(el("assist-target-status"), "");
  el("assist-target").removeAttribute("aria-invalid");
  el("order").value = selected.order.join("\n");
  clearPreview();
  renderUndo();
  renderRows();
  syncLeaveWarning();
}

function loadSheets(next, label) {
  for (const sheet of next) sheet.members = sortedMembers(sheet.members, sheet.order);
  sheets = next;
  draftLabel = label;
  deletionBySheet = new WeakMap();
  dirtySheets.clear();
  syncLeaveWarning();
  const picker = el("sheet");
  picker.replaceChildren(...sheets.map(({ name }, index) => new Option(name, String(index))));
  el("sheet-control").hidden = sheets.length < 2;
  selectSheet(0);
  el("file-state").textContent = label;
}

function canReplace() {
  return !dirtySheets.size || window.confirm("Open a new roster? Export your changes first if you want to keep them.");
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
    const bytes = await file.arrayBuffer();
    const workbook = XLSX.read(bytes, { type: "array", cellFormula: false, cellHTML: false });
    const next = [];
    for (const name of workbook.SheetNames) {
      const members = readRoster(XLSX, workbook.Sheets[name]);
      if (members) {
        const template = readExportTemplate(XLSX, bytes, workbook, name, members);
        next.push({ name, members, order: positionOrder(members), template });
      }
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
  el("assist-target").value = "Member C";
  el("assist-message").value = "Jadikan Timbalan Pengerusi 2";
  matchAssistTarget();
  syncLeaveWarning();
  message("Fictional data loaded. Select Preview change to try the sample.");
});

el("sheet").addEventListener("change", () => {
  selectSheet(Number(el("sheet").value));
  message("Worksheet selected. Edits to other worksheets stay available until this tab closes.");
});
el("search").addEventListener("input", () => renderRows());
el("select-visible").addEventListener("change", ({ target }) => {
  for (const row of el("roster-rows").rows) {
    const member = rowMembers.get(row);
    if (target.checked) selectedMembers.add(member);
    else selectedMembers.delete(member);
  }
  renderSelection();
});
el("clear-selection").addEventListener("click", () => {
  selectedMembers.clear();
  renderSelection();
  el(el("select-visible").disabled ? "search" : "select-visible").focus();
});
el("delete-selected").addEventListener("click", () => {
  const count = selectedMembers.size;
  if (count && window.confirm(`Delete ${count} selected ${count === 1 ? "member" : "members"} from this draft?`)) removeMembers(selectedMembers);
});
function setMatchStatus(status, text, error = false) {
  status.textContent = text;
  status.hidden = !text;
  status.dataset.error = error;
}

el("updates").addEventListener("input", ({ target: input }) => {
  clearPreview();
  const start = input.value.slice(0, input.selectionStart).lastIndexOf("\n") + 1;
  const line = input.value.slice(start).split("\n", 1)[0];
  const target = readUpdate(line)?.target;
  const match = target ? createMemberMatcher(data())(target) : null;
  setMatchStatus(el("update-target-status"), match?.ambiguous ? match.error : "", Boolean(match?.ambiguous));
});
function previewUpdates() {
  showProposals(proposeUpdates(el("updates").value, data(), selected.order), "manual");
  if (!proposals.length) message("Paste an update first.", true);
  else el("change-preview-title").focus();
}

function showProposals(next, source) {
  proposals = next;
  previewSource = source;
  el("change-preview").hidden = !proposals.length;
  renderChangeList(el("changes"), proposals, source);
  el("apply").disabled = !proposals.some((item) => item.changes?.length);
}

function renderChangeList(list, entries, source) {
  list.replaceChildren(...entries.map((proposal) => {
    const item = document.createElement("li");
    const details = proposal.error || (proposal.changes.length ? proposal.changes.map(({ key, before, after }) => labels[key] + ": " + (before || "blank") + " → " + after).join(" · ") : "No change.");
    const origin = source === "ilmu" ? "Draft" : "Line " + proposal.line;
    if (proposal.error) item.classList.add("match-warning");
    item.textContent = origin + " · " + (proposal.member ? proposal.member.name + " · " : "") + details;
    return item;
  }));
}
el("preview-updates").addEventListener("click", previewUpdates);

const assistForm = el("assist-form");
const assistStatus = el("assist-status");
const assistTarget = el("assist-target");

function matchAssistTarget() {
  const target = clean(assistTarget.value);
  const match = !target ? {} : /[\r\n|,]/.test(target)
    ? { error: "Enter one name or No. Pendaftaran." }
    : createMemberMatcher(data())(target);
  const detail = match.error || (match.member ? `Matched ${match.member.name || match.member.id}` : "");
  setMatchStatus(el("assist-target-status"), detail, Boolean(match.error));
  if (match.error) assistTarget.setAttribute("aria-invalid", "true");
  else assistTarget.removeAttribute("aria-invalid");
  return match;
}

assistTarget.addEventListener("input", matchAssistTarget);
assistForm.addEventListener("input", () => {
  assistStatus.textContent = "";
  if (previewSource === "ilmu") clearPreview();
});

assistForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (assistPending) return;
  if (!selected) {
    assistStatus.textContent = "Open a roster or try fictional data first.";
    return;
  }
  const targetInput = assistTarget;
  const instructionInput = el("assist-message");
  const target = clean(targetInput.value);
  const instruction = clean(instructionInput.value);
  const match = matchAssistTarget();
  if (!match.member) {
    targetInput.select();
    return;
  }
  const normalized = (value) => clean(value).normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
  const typed = normalized(instruction);
  const identifiers = [target, match.member.name, match.member.id].map(normalized).filter(Boolean);
  if (!instruction || identifiers.some((value) => (` ${typed.replace(/[,.;!?]/g, " ")} `).includes(` ${value} `))) {
    assistStatus.textContent = "Describe only the change, for example ‘Jadikan Timbalan Pengerusi’.";
    instructionInput.focus();
    return;
  }
  const sheet = selected;
  clearPreview();
  const knownPositions = [...selected.order, ...data().map(({ position }) => position)];
  const roleText = instruction.replace(/^(?:(?:please|tolong|sila|aku nak|nak)\s+)?(?:(?:change|set|update)\b(?:\s+(?:the\s+)?(?:position|role))?\s*(?:to\b|as\b)?|(?:tukar|ubah)\b(?:\s+jawatan)?\s*(?:kepada\b|ke\b)?|jadikan\b|jawatan\b)\s*[:=]?\s*/i, "")
    .replace(/\s+(?:sahaja|saja|je|only)\s*$/i, "").trim();
  const role = resolveExistingPosition(roleText, knownPositions);
  const mentionsOtherFields = /\b(?:kelas|class|sem|semester)\b|\b[A-Z]{2,6}[1-9][A-Z]\b/i.test(instruction);
  if (!mentionsOtherFields) {
    if (role.error) {
      assistStatus.textContent = role.error;
      return;
    }
    const [proposal] = proposeUpdates(target + " | jawatan=" + role.position, data(), selected.order);
    showProposals([proposal], "ilmu");
    assistStatus.textContent = proposal.changes.length ? "Review the matched position below before applying." : "The member already has this position.";
    return;
  }
  assistPending = true;
  renderStats();
  assistStatus.textContent = "Preparing your preview…";
  try {
    const response = await fetch("/api/roster-assist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: instruction }),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (selected !== sheet || clean(targetInput.value) !== target || clean(instructionInput.value) !== instruction) {
      assistStatus.textContent = "The selected draft changed. Preview the update again.";
      return;
    }
    const fields = [["kelas", result.changes.className], ["sem", result.changes.semester], ["jawatan", result.changes.position]];
    const line = [target, ...fields.filter(([, value]) => value).map(([key, value]) => `${key}=${value}`)].join(" | ");
    const [proposal] = proposeUpdates(line, data(), selected.order);
    if (proposal?.member !== match.member) {
      assistStatus.textContent = proposal?.error || "The member changed. Enter the name or No. Pendaftaran again.";
      return;
    }
    showProposals([proposal], "ilmu");
    assistStatus.textContent = proposal.changes.length ? "Review the draft below before applying." : "The member already has these details.";
  } catch (error) {
    assistStatus.textContent = error.message || "Could not draft the update. Try again or enter it manually.";
  } finally {
    assistPending = false;
    renderStats();
  }
});

el("apply").addEventListener("click", () => applyUpdates(proposals, previewSource));

function applyUpdates(entries, source) {
  let count = 0;
  const changedPositions = new Set();
  for (const { member, changes } of entries) {
    if (!changes?.length) continue;
    changes.forEach(({ key, after }) => { member[key] = after; });
    if (changes.some(({ key }) => key === "position")) changedPositions.add(member);
    count++;
  }
  if (!count) return;
  let remaining = [];
  if (source === "manual") {
    const unresolved = new Set(entries.filter(({ error }) => error).map(({ line }) => line));
    remaining = el("updates").value.split(/\r?\n/).filter((_, index) => unresolved.has(index + 1));
    el("updates").value = remaining.join("\n");
    if (!remaining.length) delete el("updates").dataset.edited;
  } else if (source === "ilmu") {
    el("assist-message").value = "";
    delete el("assist-message").dataset.edited;
    delete el("assist-target").dataset.edited;
    assistStatus.textContent = "Change applied to the roster.";
  }
  clearPreview();
  markDirty();
  reorderRows(sortedMembers(data(), selected.order), changedPositions);
  message(count + (count === 1 ? " member updated." : " members updated.") + " Rows have been sorted by position."
    + (remaining.length ? " Unmatched updates are still in the input." : ""));
}
el("sort").addEventListener("click", () => {
  const known = [...selected.order, ...data().map(({ position }) => position)];
  const requested = el("order").value.split(/\r?\n/).map(clean).filter(Boolean)
    .map((label) => resolveExistingPosition(label, known));
  const invalid = requested.find(({ error }) => error);
  if (invalid) { message(invalid.error, true); return; }
  const customOrder = [...new Map(requested.map(({ position }) => [positionRankKey(position), position])).values()];
  selected.order = customOrder.length ? customOrder : positionOrder(data());
  el("order").value = selected.order.join("\n");
  markDirty();
  reorderRows(sortedMembers(data(), selected.order));
  message("Roster sorted by position.");
});
el("add").addEventListener("click", () => {
  selected.members.unshift(Object.fromEntries(keys.map((key) => [key, ""])));
  el("search").value = "";
  clearPreview();
  markDirty();
  renderRows();
  el("roster-rows").querySelector('[data-key="name"]')?.focus();
});
el("undo-delete").addEventListener("click", () => {
  const removed = deletionBySheet.get(selected);
  if (!removed) return;
  for (const { member, index } of removed) data().splice(index, 0, member);
  selected.members = sortedMembers(data(), selected.order);
  deletionBySheet.delete(selected);
  markDirty();
  renderUndo();
  clearPreview();
  renderRows();
  message(removed.length === 1 ? "1 member restored to the draft." : `${removed.length} members restored to the draft.`);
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

const scanReview = el("scan-review");
const scanImage = el("scan-image");
const scanText = el("scan-text");
const scanFeedback = el("scan-review-status");
const scanConfirmation = el("scan-confirmation");
const confirmScan = el("confirm-scan");
let imageUrl;
let confirmPhotoDraft;

function clearPhotoDraft() {
  scanConfirmation.hidden = true;
  confirmPhotoDraft = null;
  el("scan-changes").replaceChildren();
  scanFeedback.textContent = "";
}

el("reopen-scan").addEventListener("click", () => scanReview.showModal());
el("close-scan").addEventListener("click", () => scanReview.close());
scanReview.addEventListener("close", clearPhotoDraft);
scanText.addEventListener("input", clearPhotoDraft);
confirmScan.addEventListener("click", () => confirmPhotoDraft?.());

async function importPhoto(file) {
  el("open-photo").disabled = true;
  el("reopen-scan").hidden = true;
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  scanImage.removeAttribute("src");
  scanText.value = "";
  delete scanText.dataset.edited;
  syncLeaveWarning();
  clearPhotoDraft();
  scanStatus("Preparing photo scanner…");
  try {
    const text = await scanPhoto(file, scanStatus);
    imageUrl = URL.createObjectURL(file);
    scanImage.src = imageUrl;
    scanText.value = text.trim();
    el("reopen-scan").hidden = false;
    scanStatus("Photo scanned. Review the result before updating your roster.");
    if (!text.trim()) scanFeedback.textContent = "No text found. Enter a correction or try a clearer photo.";
    if (!fullTable.open) scanReview.showModal();
  } catch (error) {
    scanStatus(error.message || "Could not read this photo.");
  } finally {
    el("open-photo").disabled = false;
  }
}

function showPhotoConfirmation(title, detail, button, confirm) {
  const heading = el("scan-confirm-title");
  heading.textContent = title;
  el("scan-confirm-detail").textContent = detail;
  confirmPhotoDraft = confirm;
  confirmScan.hidden = !confirm;
  confirmScan.textContent = button;
  scanConfirmation.hidden = false;
  heading.focus();
}

el("stage-photo-updates").addEventListener("click", () => {
  clearPhotoDraft();
  if (!selected) { scanFeedback.textContent = "Open an Excel roster first, or preview a new roster from this photo."; return; }
  const { updates } = readPhotoText(scanText.value);
  if (!updates.length) { scanFeedback.textContent = "No updates found. Check the No. Pendaftaran and the fields in the recognized text."; return; }
  const sheet = selected;
  const entries = proposeUpdates(updates.join("\n"), data(), selected.order);
  const count = entries.filter(({ changes }) => changes?.length).length;
  renderChangeList(el("scan-changes"), entries, "photo");
  showPhotoConfirmation(count ? "Apply these changes?" : "No changes ready to apply",
    count ? "Check the current and proposed values. Rows without a match stay unchanged." : "Correct the recognized text and compare again if something is missing.",
    count === 1 ? "Confirm 1 update" : `Confirm ${count} updates`, count ? () => {
      if (selected !== sheet || entries.some(({ member }) => member && !data().includes(member))) {
        clearPhotoDraft();
        scanFeedback.textContent = "The roster changed. Compare the photo again.";
        return;
      }
      applyUpdates(entries, "photo");
      delete scanText.dataset.edited;
      syncLeaveWarning();
      scanReview.close();
    } : null);
});

el("create-photo-roster").addEventListener("click", () => {
  clearPhotoDraft();
  const { members } = readPhotoText(scanText.value);
  if (!members.length) { scanFeedback.textContent = "No rows contained both a name and a recognizable No. Pendaftaran."; return; }
  const counts = idCounts(members);
  el("scan-changes").replaceChildren(...members.map((member) => {
    const row = document.createElement("li");
    const details = [member.name, member.id, member.className, member.semester && `Semester ${member.semester}`, member.position];
    if (counts.get(identity(member.id)) > 1) details.push("Repeated No. Pendaftaran");
    row.textContent = details.filter(Boolean).join(" · ");
    return row;
  }));
  const count = members.length === 1 ? "1 member" : `${members.length} members`;
  showPhotoConfirmation(`Create a draft with ${count}?`,
    selected ? "Check this list against the photo. Confirming opens a new roster in this tab." : "Check this list against the photo before confirming.",
    "Confirm and create roster", () => {
      if (!canReplace()) return;
      ++importVersion;
      loadSheets([{ name: "Scanned roster", members, order: positionOrder(members) }], "Draft from photo · " + members.length + " rows");
      markDirty();
      delete scanText.dataset.edited;
      syncLeaveWarning();
      message("Photo draft created. Compare names, numbers and positions with the original before exporting.");
      scanReview.close();
    });
});
el("download").addEventListener("click", async () => {
  if (data().some(({ name, id }) => !name || !id)) {
    message("Fill in each member’s name and No. Pendaftaran before exporting.", true);
    return;
  }
  const sheet = selected;
  const revision = dirtySheets.get(sheet);
  const members = sortedMembers(data(), sheet.order).map((member) => ({ ...member }));
  try {
    const XLSX = await getXLSX();
    await writeRosterExport(XLSX, members, sheet.template, sheet.name, makeExport(XLSX, members));
    if (dirtySheets.get(sheet) === revision) dirtySheets.delete(sheet);
    syncLeaveWarning();
    message(members.length + " members exported. Compare the new workbook against your source.");
  } catch (error) {
    message(error.message || "Could not export the workbook.", true);
  }
});

for (const id of ["updates", "assist-target", "assist-message", "scan-text"]) {
  el(id).addEventListener("input", ({ target }) => {
    if (target.value.trim()) target.dataset.edited = "true";
    else delete target.dataset.edited;
    syncLeaveWarning();
  });
}

try {
  const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
  if (saved) {
    if (saved.sheets.length) {
      loadSheets(saved.sheets, saved.label);
      el("sheet").value = String(saved.index);
      selectSheet(saved.index);
      saved.sheets.forEach((sheet, index) => { if (saved.dirty[index]) dirtySheets.set(sheet, Symbol()); });
    }
    for (const [id, value, edited] of saved.inputs) {
      el(id).value = value;
      if (edited) el(id).dataset.edited = edited;
    }
    if (el("updates").dataset.edited) el("updates").closest("details").open = true;
    if (el("scan-text").dataset.edited) el("reopen-scan").hidden = false;
    matchAssistTarget();
    message("Your roster was restored in this tab.");
    syncLeaveWarning();
  }
} catch {
  // A fresh roster remains available if a saved draft cannot be read.
}
