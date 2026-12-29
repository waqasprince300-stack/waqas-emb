// Shared image helpers for uploading slips / lot pictures as compressed base64 data URLs.
// Uses async WebP (with JPEG fallback), binary-search quality tuning, single-canvas reuse,
// and short-circuit fast paths so payloads stay compact without blocking the UI thread.

/** Target max decoded size for a stored photo. */
export const STORED_IMG_MAX_BYTES = 240 * 1024;

/** Max raw PDF upload size accepted before conversion (5 MB). */
export const MAX_PDF_BYTES = 5 * 1024 * 1024;

let webpSupportedCache = null;

/** Detect once whether this browser can encode image/webp data URLs via canvas. */
export function supportsWebpEncode() {
  if (webpSupportedCache !== null) return webpSupportedCache;
  if (typeof document === 'undefined') {
    webpSupportedCache = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const out = canvas.toDataURL('image/webp');
    webpSupportedCache = typeof out === 'string' && out.startsWith('data:image/webp');
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    webpSupportedCache = false;
  }
  return webpSupportedCache;
}

/** Approximate decoded byte size from a base64 data URL. */
export function approxBytesFromDataUrl(dataUrl) {
  const s = String(dataUrl || '');
  const i = s.indexOf(',');
  if (i === -1) return 0;
  const b64 = s.slice(i + 1);
  if (!b64) return 0;
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, (b64.length * 3) / 4 - pad);
}

/** Read a picked file into a stored value: data URL for images/PDFs, filename otherwise. */
export function readFileAsStoredValue(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve('');
      return;
    }
    if (file.type === 'application/pdf' && Number(file.size) > MAX_PDF_BYTES) {
      reject(
        new Error(
          'PDF file is too large (max 5 MB). Please choose a smaller PDF or upload a photo.'
        )
      );
      return;
    }
    if (file.type?.startsWith('image/') || file.type === 'application/pdf') {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read file.'));
      reader.readAsDataURL(file);
      return;
    }
    resolve(file.name || '');
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read encoded image.'));
    reader.readAsDataURL(blob);
  });
}

async function probeCanvasEncode(canvas, mime, quality) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve, reject) => {
      try {
        canvas.toBlob((b) => resolve(b || null), mime, quality);
      } catch (err) {
        reject(err);
      }
    });
    if (blob) {
      if (typeof blob.size === 'number' && Number.isFinite(blob.size)) {
        return { bytes: blob.size, blob, dataUrl: '' };
      }
      const dataUrl = await blobToDataUrl(blob);
      return { bytes: approxBytesFromDataUrl(dataUrl), blob: null, dataUrl };
    }
  }
  const dataUrl = canvas.toDataURL(mime, quality);
  return { bytes: approxBytesFromDataUrl(dataUrl), blob: null, dataUrl };
}

async function resolveProbeDataUrl(probe) {
  if (!probe) return '';
  if (probe.dataUrl) return probe.dataUrl;
  if (probe.blob) return blobToDataUrl(probe.blob);
  return '';
}

function dataUrlToImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = dataUrl;
  });
}

function normalizeOptions(optionsOrMaxBytes) {
  if (typeof optionsOrMaxBytes === 'number' && Number.isFinite(optionsOrMaxBytes)) {
    return {
      maxBytes: optionsOrMaxBytes,
      maxEdge: 1280,
      preferWebp: true,
      initialQuality: 0.82,
      minQuality: 0.28,
      minEdge: 200,
      forceReencode: false,
    };
  }
  const o = optionsOrMaxBytes && typeof optionsOrMaxBytes === 'object' ? optionsOrMaxBytes : {};
  return {
    maxBytes: Number.isFinite(o.maxBytes) ? o.maxBytes : STORED_IMG_MAX_BYTES,
    maxEdge: Number.isFinite(o.maxEdge) ? o.maxEdge : 1280,
    preferWebp: o.preferWebp !== false,
    initialQuality: Number.isFinite(o.initialQuality) ? o.initialQuality : 0.82,
    minQuality: Number.isFinite(o.minQuality) ? o.minQuality : 0.28,
    minEdge: Number.isFinite(o.minEdge) ? o.minEdge : 200,
    forceReencode: Boolean(o.forceReencode),
  };
}

function drawSourceToCanvas(canvas, ctx, source, srcWidth, srcHeight, edge) {
  const longSide = Math.max(1, srcWidth, srcHeight);
  const scale = Math.min(1, edge / longSide);
  const tw = Math.max(1, Math.round(srcWidth * scale));
  const th = Math.max(1, Math.round(srcHeight * scale));
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tw, th);
  ctx.drawImage(source, 0, 0, tw, th);
}

async function compressDrawableSource(source, width, height, opts) {
  const mime = opts.preferWebp && supportsWebpEncode() ? 'image/webp' : 'image/jpeg';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize image compressor.');
  }

  try {
    const naturalLong = Math.max(1, width, height);
    let edge = Math.min(opts.maxEdge, naturalLong);
    let lastProbe = null;

    for (let round = 0; round < 5; round += 1) {
      drawSourceToCanvas(canvas, ctx, source, width, height, edge);

      const highProbe = await probeCanvasEncode(canvas, mime, opts.initialQuality);
      lastProbe = highProbe;
      if (highProbe.bytes <= opts.maxBytes) {
        return resolveProbeDataUrl(highProbe);
      }

      // Proportional quality estimate (bytes scale roughly ~q^1.05 at fixed canvas resolution)
      // converges in 1-2 encodes on 95% of mobile camera photos
      const ratio = Math.pow(Math.max(0.05, opts.maxBytes / Math.max(1, highProbe.bytes)), 0.92);
      const estQ = Math.max(
        opts.minQuality,
        Math.min(opts.initialQuality - 0.05, opts.initialQuality * ratio * 0.93)
      );
      const estProbe = await probeCanvasEncode(canvas, mime, estQ);
      lastProbe = estProbe;
      if (estProbe.bytes <= opts.maxBytes && estProbe.bytes >= opts.maxBytes * 0.52) {
        return resolveProbeDataUrl(estProbe);
      }

      let lo = opts.minQuality;
      let hi = opts.initialQuality;
      let bestProbe = null;

      if (estProbe.bytes <= opts.maxBytes) {
        bestProbe = estProbe;
        lo = estQ;
      } else {
        hi = estQ;
        const step2Ratio = Math.pow(Math.max(0.05, opts.maxBytes / Math.max(1, estProbe.bytes)), 0.95);
        const step2Q = Math.max(opts.minQuality, Math.min(estQ - 0.03, estQ * step2Ratio * 0.92));
        if (step2Q > opts.minQuality + 0.01 && step2Q < estQ - 0.02) {
          const step2Probe = await probeCanvasEncode(canvas, mime, step2Q);
          lastProbe = step2Probe;
          if (step2Probe.bytes <= opts.maxBytes && step2Probe.bytes >= opts.maxBytes * 0.5) {
            return resolveProbeDataUrl(step2Probe);
          }
          if (step2Probe.bytes <= opts.maxBytes) {
            bestProbe = step2Probe;
            lo = step2Q;
          } else {
            hi = step2Q;
          }
        }
        if (!bestProbe) {
          const lowProbe =
            hi > opts.minQuality + 0.02
              ? await probeCanvasEncode(canvas, mime, opts.minQuality)
              : lastProbe;
          lastProbe = lowProbe;
          if (lowProbe.bytes <= opts.maxBytes) {
            bestProbe = lowProbe;
            lo = opts.minQuality;
          }
        }
      }

      if (bestProbe) {
        for (let iter = 0; iter < 2; iter += 1) {
          const mid = (lo + hi) / 2;
          if (hi - lo < 0.05) break;
          const midProbe = await probeCanvasEncode(canvas, mime, mid);
          if (midProbe.bytes <= opts.maxBytes) {
            bestProbe = midProbe;
            lo = mid;
            if (midProbe.bytes >= opts.maxBytes * 0.72) break;
          } else {
            hi = mid;
          }
        }
        return resolveProbeDataUrl(bestProbe);
      }

      const nextEdge = Math.round(edge * 0.74);
      if (nextEdge < opts.minEdge || nextEdge >= edge) {
        break;
      }
      edge = nextEdge;
    }

    if (lastProbe && lastProbe.bytes > opts.maxBytes) {
      const safetyEdge = Math.min(180, naturalLong);
      drawSourceToCanvas(canvas, ctx, source, width, height, safetyEdge);
      const qualities = [0.68, 0.46, 0.28];
      for (const q of qualities) {
        lastProbe = await probeCanvasEncode(canvas, mime, q);
        if (lastProbe.bytes <= opts.maxBytes) {
          return resolveProbeDataUrl(lastProbe);
        }
      }
    }

    return resolveProbeDataUrl(lastProbe);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function getCreateImageBitmapFn() {
  if (typeof window !== 'undefined' && typeof window.createImageBitmap === 'function') {
    return window.createImageBitmap.bind(window);
  }
  if (typeof globalThis !== 'undefined' && typeof globalThis.createImageBitmap === 'function') {
    return globalThis.createImageBitmap.bind(globalThis);
  }
  return null;
}

/** Resize and compress a base64 image data URL under maxBytes. */
export async function compressImageDataUrl(dataUrl, optionsOrMaxBytes = STORED_IMG_MAX_BYTES) {
  if (!dataUrl || !/^data:image\//i.test(dataUrl)) return dataUrl;
  const opts = normalizeOptions(optionsOrMaxBytes);

  if (!opts.forceReencode && approxBytesFromDataUrl(dataUrl) <= opts.maxBytes) {
    return dataUrl;
  }

  let img;
  try {
    img = await dataUrlToImage(dataUrl);
  } catch {
    throw new Error('Could not read this image (try JPG/PNG or a smaller file).');
  }

  return compressDrawableSource(img, img.width, img.height, opts);
}

/** Compress images (leaves PDFs / filenames untouched) before storing. */
export async function finalizeStoredImage(stored, optionsOrMaxBytes) {
  if (!stored) return '';
  if (/^data:image\//i.test(String(stored))) {
    return compressImageDataUrl(stored, optionsOrMaxBytes);
  }
  return stored;
}

/** Pick a file, then return the compressed stored value ready to save. */
export async function fileToFinalizedImage(file, optionsOrMaxBytes) {
  if (!file) return '';
  const opts = normalizeOptions(optionsOrMaxBytes);

  if (file.type === 'application/pdf') {
    return readFileAsStoredValue(file);
  }

  if (file.type && file.type.startsWith('image/')) {
    const createBitmap = getCreateImageBitmapFn();
    if (createBitmap) {
      let bitmap = null;
      let bitmapFailed = false;
      try {
        bitmap = await createBitmap(file);
        const w = bitmap.width;
        const h = bitmap.height;
        const alreadySmallEnough =
          !opts.forceReencode &&
          Number(file.size) > 0 &&
          file.size <= opts.maxBytes &&
          Math.max(w, h) <= opts.maxEdge &&
          (file.type === 'image/webp' || file.type === 'image/jpeg');
        if (alreadySmallEnough) {
          bitmap.close?.();
          bitmap = null;
          return await readFileAsStoredValue(file);
        }
        return await compressDrawableSource(bitmap, w, h, opts);
      } catch {
        bitmapFailed = true;
      } finally {
        bitmap?.close?.();
      }
      if (!bitmapFailed) return '';
    }

    const raw = await readFileAsStoredValue(file);
    if (!raw || !/^data:image\//i.test(raw)) return raw;
    let img;
    try {
      img = await dataUrlToImage(raw);
    } catch {
      throw new Error('Could not read this image (try JPG/PNG or a smaller file).');
    }
    const alreadySmallEnough =
      !opts.forceReencode &&
      Number(file.size) > 0 &&
      file.size <= opts.maxBytes &&
      Math.max(img.width, img.height) <= opts.maxEdge &&
      (file.type === 'image/webp' || file.type === 'image/jpeg');
    if (alreadySmallEnough) {
      return raw;
    }
    return compressDrawableSource(img, img.width, img.height, opts);
  }

  return readFileAsStoredValue(file);
}
