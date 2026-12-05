"use strict";

const SAMPLE_DATA = [
  "LAB-014 | Lab 2 | Working",
  "lab-014 | Lab 3 | Needs inspection",
  "LAB-016 | | Working",
].join("\n");

const records = [];
// Current DOM references for each record, so error flags can be updated
// without rebuilding the DOM (typing focus is preserved).
const recordRefs = [];
const el = (id) => document.getElementById(id);

function parsePaste(text) {
  records.length = 0;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    if (raw.trim() === "") return;
    const parts = raw.split("|").map((p) => p.trim());
    records.push(makeRecord(raw, idx + 1, parts, parts.length !== 3));
  });
}

function makeRecord(raw, line, parts, badFormat = false, extracted = false) {
  return {
    raw, line, parts, badFormat, extracted,
    id: parts[0] ?? "", location: parts[1] ?? "", status: parts[2] ?? "",
  };
}

function extractCommonNote(note) {
  const asset = note.match(/\b(?:asset(?:\s+id)?[\s:#-]+)?((?:laptop|computer|desktop|monitor|printer|projector|projektor|komputer|pencetak|pc|tablet|kamera|router)\s*[-#]?\s*\d+[a-z]?)\b/i)
    ?? note.match(/\b([a-z]{2,10}-\d+[a-z]?)\b/i);
  const locations = note.matchAll(/\b((?:lab(?:oratory)?|makmal|room|bilik|block|blok|stor(?:e|eroom)?|level|aras)\s*[-#]?\s*[a-z]?\d+[a-z]?)\b/gi);
  const location = Array.from(locations).find((match) => match[1].toLowerCase() !== asset?.[1].toLowerCase());
  const statuses = [
    [/\b(?:tak|tidak)\s+(?:berfungsi|hidup|boleh\s+(?:hidup|guna|on))\b|\b(?:not working|out of order|rosak|broken)\b|\bwon['’]?t\s+(?:turn on|start)\b/i, "Not working"],
    [/\b(?:perlu\s+(?:diperiksa|semak|servis)|needs?\s+(?:inspection|repair|service))\b/i, "Needs inspection"],
    [/\b(?:tak|tidak|bukan|not)\b/i, ""],
    [/\b(?:working|functional|berfungsi|(?:masih\s+)?elok?|okay|ok|baik)\b/i, "Working"],
  ];
  return [asset?.[1] ?? "", location?.[1] ?? "", statuses.find(([pattern]) => pattern.test(note))?.[1] ?? ""];
}

function textLines(text) {
  return text.split(/\r?\n/).map((raw, index) => ({ raw, line: index + 1 })).filter(({ raw }) => raw.trim());
}

function showDrafts(lines, parts, message) {
  records.length = 0;
  lines.forEach(({ raw, line }, index) => records.push(makeRecord(raw, line, parts[index], false, true)));
  showExtractionMessage(lines.length ? message : "Enter at least one note to extract.");
  renderReview();
}

function showExtractionMessage(message) {
  el("extract-message").textContent = message;
  el("extract-message").hidden = !message;
}

async function extractWithModel() {
  const source = el("paste-area").value;
  const lines = textLines(source);
  const code = el("model-code").value.trim();
  if (!lines.length || !code) {
    showExtractionMessage("Enter your notes and an ILMU access code.");
    return;
  }
  const button = el("btn-model");
  button.disabled = true;
  showExtractionMessage("ILMU is reading your notes…");
  try {
    const response = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: lines.map(({ raw }) => raw), code }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(response.status === 403 ? "The ILMU access code was not accepted." : response.status === 413 ? "Try a shorter batch, up to 20 lines and 4,000 characters." : "ILMU could not extract these notes. Try local extraction or enter the fields manually.");
    const { rows } = await response.json();
    if (!Array.isArray(rows) || rows.length !== lines.length || rows.some((row) => !Array.isArray(row) || row.length !== 3 || row.some((value) => typeof value !== "string"))) {
      throw new Error("ILMU returned an incomplete draft. Try local extraction or enter the fields manually.");
    }
    if (el("paste-area").value !== source) {
      showExtractionMessage("Your notes changed. Run extraction again to review the current text.");
      return;
    }
    showDrafts(lines, rows, "ILMU AI draft. Check each row against its original note.");
  } catch (error) {
    showExtractionMessage(error.name === "TimeoutError" ? "ILMU took too long. Try local extraction or try again." : error instanceof TypeError ? "Could not reach ILMU. Try local extraction or try again." : error.message);
  } finally {
    button.disabled = false;
  }
}

function normalizeId(v) {
  return v.trim().toLowerCase();
}

// Recompute issue flags only, from each record's current values.
// The id/location/status values are NEVER written back here.
function revalidate() {
  // A Map, not a plain object, so literal IDs like "constructor" are not
  // treated as prototype keys.
  const dupCounts = new Map();
  records.forEach((r) => {
    if (!r.badFormat && r.id.trim() !== "") {
      const key = normalizeId(r.id);
      dupCounts.set(key, (dupCounts.get(key) || 0) + 1);
    }
  });

  const counts = { dupRecords: 0, emptyId: 0, emptyLoc: 0, emptyStatus: 0, badFormat: 0 };
  records.forEach((r) => {
    r.dup = !r.badFormat && r.id.trim() !== "" && dupCounts.get(normalizeId(r.id)) > 1;
    r.emptyId = !r.badFormat && r.id.trim() === "";
    r.emptyLoc = !r.badFormat && r.location.trim() === "";
    r.emptyStatus = !r.badFormat && r.status.trim() === "";
    if (r.badFormat) counts.badFormat++;
    else {
      if (r.dup) counts.dupRecords++;
      if (r.emptyId) counts.emptyId++;
      if (r.emptyLoc) counts.emptyLoc++;
      if (r.emptyStatus) counts.emptyStatus++;
    }
  });
  return counts;
}

function csvCell(value) {
  let v = String(value);
  // Protect values that Excel could interpret as spreadsheet formulas.
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
  v = v.replace(/"/g, '""');
  return '"' + v + '"';
}

function exportCsv() {
  const rows = [["Asset ID", "Location", "Status"].map(csvCell).join(",")];
  records.forEach((r) => {
    rows.push([r.id, r.location, r.status].map(csvCell).join(","));
  });
  // BOM so Excel reads Unicode characters correctly.
  const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "bijakassets.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  const n = records.length;
  el("export-confirm").textContent =
    `${n} record${n === 1 ? "" : "s"} exported. The file can be reopened in Excel.`;
}

function issuesRemaining() {
  return records.some((r) => r.badFormat || r.dup || r.emptyLoc || r.emptyStatus || r.emptyId);
}

function applyErrorFlags(refs, r) {
  const hasIssue = r.badFormat || r.dup || r.emptyId || r.emptyLoc || r.emptyStatus;
  if (refs.cardEl) refs.cardEl.classList.toggle("has-issue", hasIssue);
  const flags = {
    id: r.badFormat ? "" : r.emptyId ? "Enter an asset ID." : r.dup ? "This ID appears on another line." : "",
    location: r.badFormat ? "" : r.emptyLoc ? "Enter a location." : "",
    status: r.badFormat ? "" : r.emptyStatus ? "Enter a status." : "",
  };
  ["id", "location", "status"].forEach((name) => {
    const input = refs.inputs[name];
    const err = refs.errs[name];
    if (!input || !err) return;
    const msg = flags[name];
    if (msg) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", err.id);
      err.textContent = msg;
      err.hidden = false;
    } else {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
      err.hidden = true;
    }
  });
}

function renderSummary() {
  const counts = revalidate();
  setIssue("issue-dup", "dup-count", counts.dupRecords, counts.dupRecords > 0, "record", "records");
  setIssue("issue-empty-loc", "empty-loc-count", counts.emptyLoc, counts.emptyLoc > 0, "record", "records");
  setIssue("issue-empty-status", "empty-status-count", counts.emptyStatus, counts.emptyStatus > 0, "record", "records");
  setIssue("issue-empty-id", "empty-id-count", counts.emptyId, counts.emptyId > 0, "record", "records");
  setIssue("issue-bad-format", "bad-format-count", counts.badFormat, counts.badFormat > 0, "line", "lines");

  const status = el("export-status");
  const btn = el("btn-export");
  const hasRecords = records.length > 0;
  const clean = hasRecords && !issuesRemaining();
  const countLabel = hasRecords ? `${records.length} ${records.length === 1 ? "record" : "records"}` : "No records loaded";
  if (el("record-count").textContent !== countLabel) el("record-count").textContent = countLabel;
  el("issue-summary").classList.toggle("is-ready", clean);

  if (!hasRecords) {
    status.textContent = "Export is not available: there are no records.";
    status.className = "export-status blocked";
    btn.disabled = true;
  } else if (!clean) {
    status.textContent = "Fix the flagged fields before exporting.";
    status.className = "export-status blocked";
    btn.disabled = true;
  } else {
    status.textContent = "Ready to export";
    status.className = "export-status ok";
    btn.disabled = false;
  }
}

function setIssue(liId, countId, count, has, singular, plural) {
  el(countId).textContent = has ? `${count} ${count === 1 ? singular : plural}` : "0";
  el(liId).classList.toggle("no-issue", !has);
}

function makeField(labelText, inputId, value, refs, name) {
  const wrap = document.createElement("div");
  wrap.className = "field";
  const label = document.createElement("label");
  label.htmlFor = inputId;
  label.textContent = labelText;
  const input = document.createElement("input");
  input.id = inputId;
  input.type = "text";
  input.value = value;
  const err = document.createElement("span");
  err.className = "field-error";
  err.id = inputId + "-err";
  err.hidden = true;
  wrap.append(label, input, err);
  refs.inputs[name] = input;
  refs.errs[name] = err;
  return { wrap, input };
}

function renderRecords() {
  const list = el("record-list");
  list.innerHTML = "";
  recordRefs.length = 0;
  list.className = "record-list";

  records.forEach((r, i) => {
    const refs = { cardEl: null, inputs: {}, errs: {} };
    recordRefs.push(refs);

    const card = document.createElement("div");
    card.className = "record";
    refs.cardEl = card;

    const lineNo = document.createElement("div");
    lineNo.className = "line-no";
    lineNo.textContent = "Line " + r.line;
    card.appendChild(lineNo);

    const fields = document.createElement("div");
    fields.className = "record-fields";

    if (r.badFormat) {
      const p = document.createElement("p");
      p.className = "format-issue";
      p.textContent = "Expected three fields separated by |.";
      const raw = document.createElement("span");
      raw.className = "mono";
      raw.textContent = r.raw;
      p.appendChild(raw);
      fields.appendChild(p);

      const hint = document.createElement("p");
      hint.className = "format-hint";
      hint.textContent = "Enter Asset ID | Location | Status.";
      fields.appendChild(hint);

      const fix = document.createElement("div");
      fix.className = "field";
      const fixId = "fix-" + i;
      const label = document.createElement("label");
      label.htmlFor = fixId;
      label.textContent = "Fix this line";
      const input = document.createElement("input");
      input.id = fixId;
      input.type = "text";
      input.value = r.raw;
      const applyFix = () => {
        r.raw = input.value;
        r.parts = input.value.split("|").map((s) => s.trim());
        r.badFormat = r.parts.length !== 3;
        if (!r.badFormat) {
          r.id = r.parts[0];
          r.location = r.parts[1];
          r.status = r.parts[2];
        }
        renderSummary();
        recordRefs.forEach((refs2, j) => applyErrorFlags(refs2, records[j]));
      };
      input.addEventListener("input", applyFix);
      fix.append(label, input);
      fields.appendChild(fix);
    } else {
      const mk = (name, labelText) => {
        const { wrap, input } = makeField(labelText, `${name}-${i}`, r[name], refs, name);
        input.addEventListener("input", () => {
          // The edited field is the single source of truth for its value.
          r[name] = input.value;
          // Update flags on all records (including both halves of a
          // duplicate ID pair) without rebuilding the DOM, so typing
          // focus is preserved.
          renderSummary();
          recordRefs.forEach((refs2, j) => applyErrorFlags(refs2, records[j]));
        });
        fields.appendChild(wrap);
      };
      mk("id", "Asset ID");
      mk("location", "Location");
      mk("status", "Status");
      if (r.extracted) {
        const source = document.createElement("details");
        source.className = "source-reference";
        const label = document.createElement("summary");
        label.textContent = "Original note";
        const note = document.createElement("p");
        note.textContent = r.raw;
        source.append(label, note);
        fields.appendChild(source);
      }
    }

    card.appendChild(fields);
    list.appendChild(card);
  });

  recordRefs.forEach((refs, j) => applyErrorFlags(refs, records[j]));
}

function parseAndRender() {
  parsePaste(el("paste-area").value);
  showExtractionMessage("");
  renderReview();
}

function renderReview() {
  el("results").hidden = records.length === 0;
  el("empty-ledger").hidden = records.length > 0;
  renderSummary();
  renderRecords();
  el("export-confirm").textContent = "";
  if (records.length > 0) {
    el("review-heading").focus();
  }
}

el("btn-parse").addEventListener("click", parseAndRender);
el("btn-extract").addEventListener("click", () => {
  const lines = textLines(el("paste-area").value);
  showDrafts(lines, lines.map(({ raw }) => extractCommonNote(raw)), "Local draft. Check extracted fields and fill in anything missing.");
});
el("btn-model").addEventListener("click", extractWithModel);
fetch("/api/extract").then((response) => response.ok ? response.json() : null).then((config) => {
  if (config?.available) {
    el("model-options").hidden = false;
    el("privacy-note").textContent = "Local extraction stays in this browser.";
  }
}).catch(() => {});

el("btn-sample").addEventListener("click", () => {
  el("paste-area").value = SAMPLE_DATA;
  el("sample-note").hidden = false;
  parseAndRender();
});

el("paste-area").addEventListener("input", () => {
  if (el("paste-area").value !== SAMPLE_DATA) el("sample-note").hidden = true;
});

el("btn-export").addEventListener("click", exportCsv);

el("paste-area").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) parseAndRender();
});
