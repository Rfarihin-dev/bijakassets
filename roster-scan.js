let engine;

function loadEngine() {
  if (globalThis.Tesseract) return Promise.resolve(globalThis.Tesseract);
  if (!engine) {
    engine = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "vendor/tesseract.min.js";
      script.onload = () => globalThis.Tesseract ? resolve(globalThis.Tesseract) : reject(new Error("Could not load the scanner."));
      script.onerror = () => reject(new Error("Could not load the scanner. Check your connection and try again."));
      document.head.append(script);
    }).catch((error) => { engine = null; throw error; });
  }
  return engine;
}

export async function scanPhoto(file, onStatus) {
  if (!/^image\/(?:png|jpeg|webp)$/i.test(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG or WebP photo under 12 MB.");
  }
  const Tesseract = await loadEngine();
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  try {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  let worker;
  let expired = false;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error("The scan took too long. Check your connection or try a smaller, clearer photo."));
    }, 90000);
  });
  try {
    return await Promise.race([timeout, (async () => {
      worker = await Tesseract.createWorker("eng", 1, {
        workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js",
        corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0",
        langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int",
        logger: ({ status, progress }) => {
          if (!expired && status === "recognizing text") onStatus("Reading photo… " + Math.round(progress * 100) + "%");
        },
      });
      if (expired) { await worker.terminate(); return ""; }
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
      const { data } = await worker.recognize(canvas);
      return data.text;
    })()]);
  } finally {
    clearTimeout(timer);
    if (worker) await worker.terminate();
  }
}
