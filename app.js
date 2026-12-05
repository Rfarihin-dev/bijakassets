"use strict";

const SAMPLE_DATA = [
  "LAB-014 | Makmal 2 | Berfungsi",
  "lab-014 | Makmal 3 | Perlu diperiksa",
  "LAB-016 | | Berfungsi",
].join("\n");

const records = [];
// Rujukan elemen DOM semasa bagi setiap rekod, supaya tanda ralat boleh
// dikemas kini tanpa membina semula DOM (fokus menaip tidak terganggu).
const recordRefs = [];
let sampleLoaded = false;
const el = (id) => document.getElementById(id);

function parsePaste(text) {
  records.length = 0;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    if (raw.trim() === "") return;
    const parts = raw.split("|").map((p) => p.trim());
    records.push({
      line: idx + 1,
      raw,
      parts,
      badFormat: parts.length !== 3,
      id: parts[0] ?? "",
      location: parts[1] ?? "",
      status: parts[2] ?? "",
      dup: false,
      emptyId: false,
      emptyLoc: false,
      emptyStatus: false,
    });
  });
}

function normalizeId(v) {
  return v.trim().toLowerCase();
}

// Kira semula bendera isu sahaja daripada nilai semasa setiap rekod.
// Nilai id/location/status TIDAK ditulis balik di sini.
function revalidate() {
  // Map, bukan objek biasa, supaya ID literal seperti "constructor" tidak
  // ditafsir sebagai kekunci prototaip.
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
  // Lindungi nilai yang mungkin ditafsir sebagai formula dalam Excel.
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
  v = v.replace(/"/g, '""');
  return '"' + v + '"';
}

function exportCsv() {
  const rows = [["ID Aset", "Lokasi", "Status"].map(csvCell).join(",")];
  records.forEach((r) => {
    rows.push([r.id, r.location, r.status].map(csvCell).join(","));
  });
  // BOM supaya Excel membaca aksara Unicode dengan betul.
  const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "semak-aset.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  el("export-confirm").textContent = `${records.length} rekod telah dieksport. Fail boleh dibuka semula dalam Excel.`;
}

function issuesRemaining() {
  return records.some((r) => r.badFormat || r.dup || r.emptyLoc || r.emptyStatus || r.emptyId);
}

function applyErrorFlags(refs, r) {
  const hasIssue = r.badFormat || r.dup || r.emptyId || r.emptyLoc || r.emptyStatus;
  if (refs.cardEl) refs.cardEl.classList.toggle("has-issue", hasIssue);
  const flags = {
    id: r.badFormat ? "" : r.emptyId ? "ID Aset kosong." : r.dup ? "ID ini berkongsi dengan rekod lain (tidak kira huruf besar/kecil)." : "",
    location: r.badFormat ? "" : r.emptyLoc ? "Lokasi kosong." : "",
    status: r.badFormat ? "" : r.emptyStatus ? "Status kosong." : "",
  };
  ["id", "location", "status"].forEach((name) => {
    const input = refs.inputs[name];
    const err = refs.errs[name];
    if (!input || !err) return;
    const msg = flags[name];
    if (msg) {
      input.setAttribute("aria-invalid", "true");
      err.textContent = msg;
      err.hidden = false;
    } else {
      input.removeAttribute("aria-invalid");
      err.hidden = true;
    }
  });
}

function renderSummary() {
  const counts = revalidate();
  setIssue("issue-dup", "dup-count", counts.dupRecords, counts.dupRecords > 0, "rekod bertindih");
  setIssue("issue-empty-loc", "empty-loc-count", counts.emptyLoc, counts.emptyLoc > 0, "rekod");
  setIssue("issue-empty-status", "empty-status-count", counts.emptyStatus, counts.emptyStatus > 0, "rekod");
  setIssue("issue-empty-id", "empty-id-count", counts.emptyId, counts.emptyId > 0, "rekod");
  setIssue("issue-bad-format", "bad-format-count", counts.badFormat, counts.badFormat > 0, "baris");

  const status = el("export-status");
  const btn = el("btn-export");
  const hasRecords = records.length > 0;
  const clean = hasRecords && !issuesRemaining();

  if (!hasRecords) {
    status.textContent = "Eksport tidak boleh dibuat: tiada rekod.";
    status.className = "export-status blocked";
    btn.disabled = true;
  } else if (!clean) {
    status.textContent = "Eksport tidak boleh dibuat: betulkan isu bertanda pada setiap rekod dahulu.";
    status.className = "export-status blocked";
    btn.disabled = true;
  } else {
    status.textContent = "Semua rekod lengkap. Anda boleh eksport sekarang.";
    status.className = "export-status ok";
    btn.disabled = false;
  }
}

function setIssue(liId, countId, count, has, unit) {
  el(countId).textContent = has ? `${count} ${unit}` : "0";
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
    lineNo.textContent = "Baris " + r.line;
    card.appendChild(lineNo);

    const fields = document.createElement("div");
    fields.className = "record-fields";

    if (r.badFormat) {
      const p = document.createElement("p");
      p.className = "format-issue";
      p.textContent = "Format salah: baris ini tidak mengandungi 3 bahagian dipisahkan tanda \"|\".";
      const raw = document.createElement("span");
      raw.className = "mono";
      raw.textContent = r.raw;
      p.appendChild(raw);
      fields.appendChild(p);

      const hint = document.createElement("p");
      hint.className = "format-hint";
      hint.textContent = "Cara betulkan: edit teks di bawah supaya menjadi ID Aset | Lokasi | Status. Catatan asal tidak hilang.";
      fields.appendChild(hint);

      const fix = document.createElement("div");
      fix.className = "field";
      const fixId = "fix-" + i;
      const label = document.createElement("label");
      label.htmlFor = fixId;
      label.textContent = "Betulkan baris ini";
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
          // Medan yang diedit adalah satu-satu sumber nilai.
          r[name] = input.value;
          // Kemas kini bendera semua rekod (termasuk pasangan ID bertindih)
          // tanpa membina semula DOM, supaya fokus menaip kekal.
          renderSummary();
          recordRefs.forEach((refs2, j) => applyErrorFlags(refs2, records[j]));
        });
        fields.appendChild(wrap);
      };
      mk("id", "ID Aset");
      mk("location", "Lokasi");
      mk("status", "Status");
    }

    card.appendChild(fields);
    list.appendChild(card);
  });

  recordRefs.forEach((refs, j) => applyErrorFlags(refs, records[j]));
}

function parseAndRender() {
  parsePaste(el("paste-area").value);
  revalidate();
  el("results").hidden = records.length === 0;
  renderSummary();
  renderRecords();
  el("export-confirm").textContent = "";
  if (records.length > 0) {
    el("results").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

el("btn-parse").addEventListener("click", parseAndRender);

el("btn-sample").addEventListener("click", () => {
  el("paste-area").value = SAMPLE_DATA;
  sampleLoaded = true;
  el("sample-note").hidden = false;
  parseAndRender();
});

el("btn-export").addEventListener("click", exportCsv);

el("paste-area").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) parseAndRender();
});
