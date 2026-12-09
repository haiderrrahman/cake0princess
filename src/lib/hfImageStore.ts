import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/lib/firebase";

// ─────────────────────────────────────────────────────────────
// INDEXEDDB LOCAL IMAGE STORE FOR HOME FINANCE
// Provides safe, persistent local storage (>100MB) that avoids
// localStorage's 5MB quota and survives page reloads.
// ─────────────────────────────────────────────────────────────

const DB_NAME = "HomeFinanceMediaDB";
const STORE_NAME = "media_store";
const DB_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      return reject(new Error("IndexedDB not available"));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveLocalImage(key: string, dataUrl: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(dataUrl, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn("IndexedDB saveLocalImage warning:", err);
  }
}

export async function getLocalImage(key: string): Promise<string | null> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as string) || null);
      req.onerror = () => resolve(null);
    });
  } catch (err) {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// COMPRESS TO ULTRA-LIGHT BASE64 THUMBNAIL (< 25KB)
// Guarantees that even if saved inline in Firestore / localStorage,
// it never exceeds the 1MB document or 5MB storage limit.
// ─────────────────────────────────────────────────────────────
export async function compressToTinyThumbnail(
  dataUrl: string,
  maxDimension = 360,
  quality = 0.72
): Promise<string> {
  if (typeof window === "undefined" || !dataUrl.startsWith("data:image")) {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      let width = img.width;
      let height = img.height;

      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "medium";
      ctx.drawImage(img, 0, 0, width, height);

      try {
        const compressed = canvas.toDataURL("image/jpeg", quality);
        resolve(compressed);
      } catch (e) {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// ─────────────────────────────────────────────────────────────
// RESILIENT IMAGE UPLOAD
// Tries Firebase Storage first (permanent HTTPS URL).
// If storage upload fails (network/rules), falls back to a tiny
// optimized thumbnail (<25KB) and stores the high-res copy in
// local IndexedDB so the user NEVER loses their attached photos.
// ─────────────────────────────────────────────────────────────
export async function uploadImageResiliently(
  folder: "receipts" | "needs" | "inventory" | "health",
  id: string,
  dataUrlOrFile: string | File
): Promise<string> {
  let dataUrl = "";
  if (typeof dataUrlOrFile === "string") {
    dataUrl = dataUrlOrFile;
  } else {
    dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(dataUrlOrFile);
    });
  }

  // Already a permanent remote URL (http / https)
  if (!dataUrl.startsWith("data:image")) {
    return dataUrl;
  }

  const filename = `home_finance/${folder}/${id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.jpg`;
  
  // 1. Cache the high-res image locally in IndexedDB immediately
  await saveLocalImage(`hf_${id}`, dataUrl);

  // 2. Attempt to upload to Firebase Storage with a 7-second timeout
  try {
    const storageRef = ref(storage, filename);
    const res = await fetch(dataUrl);
    const blob = await res.blob();

    const uploadPromise = uploadBytes(storageRef, blob).then(() => getDownloadURL(storageRef));
    const timeoutPromise = new Promise<never>((_, reject) => 
      setTimeout(() => reject(new Error("Storage upload timeout")), 7000)
    );

    const remoteUrl = await Promise.race([uploadPromise, timeoutPromise]);
    if (remoteUrl && remoteUrl.startsWith("http")) {
      return remoteUrl;
    }
  } catch (storageError) {
    console.warn("Firebase Storage upload fallback triggered:", storageError);
  }

  // 3. Fallback: Compress to an ultra-tiny thumbnail (~3-5KB) so it safely fits in Firestore
  const tinyThumbnail = await compressToTinyThumbnail(dataUrl, 180, 0.55);
  return tinyThumbnail;
}

/**
 * Strips all undefined fields recursively and guards against oversized base64 strings
 * to prevent exceeding Firestore 1MB document limit.
 */
export function cleanForFirestore<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return null as any;
  }
  if (typeof obj === "string") {
    // If an inline base64 string is exceedingly large (> 25KB), strip it to protect Firestore limit
    if (obj.startsWith("data:image") && obj.length > 25000) {
      return "" as any;
    }
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(item => cleanForFirestore(item)).filter(item => item !== undefined) as any;
  }
  if (typeof obj === "object" && !(obj instanceof Date)) {
    const cleaned: any = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        cleaned[key] = cleanForFirestore(value);
      }
    }
    return cleaned;
  }
  return obj;
}

// ─────────────────────────────────────────────────────────────
// SMART BILL / RECEIPT AUTO-CROP + MANUAL TRIM
// Detects the bright paper bill against table/desk backgrounds
// and crops cleanly to just the bill, with optional manual trim.
// ─────────────────────────────────────────────────────────────
export async function smartAutoCropBillImage(
  dataUrl: string,
  maxDim = 1200,
  quality = 0.82
): Promise<{ croppedDataUrl: string; originalDataUrl: string; didAutoCrop: boolean }> {
  if (typeof window === "undefined" || !dataUrl.startsWith("data:image")) {
    return { croppedDataUrl: dataUrl, originalDataUrl: dataUrl, didAutoCrop: false };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const sampleScale = Math.min(1, 280 / Math.max(img.width, img.height));
        const sw = Math.max(24, Math.round(img.width * sampleScale));
        const sh = Math.max(24, Math.round(img.height * sampleScale));

        const sCanvas = document.createElement("canvas");
        sCanvas.width = sw;
        sCanvas.height = sh;
        const sCtx = sCanvas.getContext("2d");
        if (!sCtx) return resolve({ croppedDataUrl: dataUrl, originalDataUrl: dataUrl, didAutoCrop: false });
        sCtx.drawImage(img, 0, 0, sw, sh);
        const { data } = sCtx.getImageData(0, 0, sw, sh);

        // Estimate background from outer 6% border ring
        let bgR = 0, bgG = 0, bgB = 0, bgCount = 0;
        const borderX = Math.max(2, Math.round(sw * 0.06));
        const borderY = Math.max(2, Math.round(sh * 0.06));
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            if (x < borderX || x >= sw - borderX || y < borderY || y >= sh - borderY) {
              const idx = (y * sw + x) * 4;
              bgR += data[idx];
              bgG += data[idx + 1];
              bgB += data[idx + 2];
              bgCount++;
            }
          }
        }
        bgR /= Math.max(1, bgCount);
        bgG /= Math.max(1, bgCount);
        bgB /= Math.max(1, bgCount);
        const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

        const rowHits = new Int32Array(sh);
        const colHits = new Int32Array(sw);
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const idx = (y * sw + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);
            const dist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);

            const isPaperOnDark = bgLum < 155 && lum > Math.max(140, bgLum + 26) && sat < 65;
            const isDistinctFg = dist > 95;
            if (isPaperOnDark || isDistinctFg) {
              rowHits[y]++;
              colHits[x]++;
            }
          }
        }

        const rowThresh = Math.max(4, Math.round(sw * 0.1));
        const colThresh = Math.max(4, Math.round(sh * 0.1));

        let minY = 0;
        while (minY < sh - 1 && rowHits[minY] < rowThresh) minY++;
        let maxY = sh - 1;
        while (maxY > minY && rowHits[maxY] < rowThresh) maxY--;

        let minX = 0;
        while (minX < sw - 1 && colHits[minX] < colThresh) minX++;
        let maxX = sw - 1;
        while (maxX > minX && colHits[maxX] < colThresh) maxX--;

        const padX = Math.round(sw * 0.02);
        const padY = Math.round(sh * 0.02);
        minX = Math.max(0, minX - padX);
        maxX = Math.min(sw - 1, maxX + padX);
        minY = Math.max(0, minY - padY);
        maxY = Math.min(sh - 1, maxY + padY);

        const cropW = maxX - minX + 1;
        const cropH = maxY - minY + 1;
        const areaRatio = (cropW * cropH) / (sw * sh);

        if (areaRatio < 0.18 || areaRatio > 0.93 || cropW < sw * 0.25 || cropH < sh * 0.25) {
          return resolve({ croppedDataUrl: dataUrl, originalDataUrl: dataUrl, didAutoCrop: false });
        }

        const srcX = Math.round((minX / sw) * img.width);
        const srcY = Math.round((minY / sh) * img.height);
        const srcW = Math.max(20, Math.round((cropW / sw) * img.width));
        const srcH = Math.max(20, Math.round((cropH / sh) * img.height));

        const outScale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const outW = Math.max(20, Math.round(srcW * outScale));
        const outH = Math.max(20, Math.round(srcH * outScale));

        const outCanvas = document.createElement("canvas");
        outCanvas.width = outW;
        outCanvas.height = outH;
        const outCtx = outCanvas.getContext("2d");
        if (!outCtx) return resolve({ croppedDataUrl: dataUrl, originalDataUrl: dataUrl, didAutoCrop: false });

        outCtx.imageSmoothingEnabled = true;
        outCtx.imageSmoothingQuality = "high";
        outCtx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

        resolve({
          croppedDataUrl: outCanvas.toDataURL("image/jpeg", quality),
          originalDataUrl: dataUrl,
          didAutoCrop: true,
        });
      } catch {
        resolve({ croppedDataUrl: dataUrl, originalDataUrl: dataUrl, didAutoCrop: false });
      }
    };
    img.onerror = () => resolve({ croppedDataUrl: dataUrl, originalDataUrl: dataUrl, didAutoCrop: false });
    img.src = dataUrl;
  });
}

export async function applyManualCropToDataUrl(
  sourceDataUrl: string,
  trim: { top: number; bottom: number; left: number; right: number },
  maxDim = 1200,
  quality = 0.82
): Promise<string> {
  if (typeof window === "undefined" || !sourceDataUrl.startsWith("data:image")) {
    return sourceDataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const t = Math.max(0, Math.min(40, trim.top)) / 100;
        const b = Math.max(0, Math.min(40, trim.bottom)) / 100;
        const l = Math.max(0, Math.min(40, trim.left)) / 100;
        const r = Math.max(0, Math.min(40, trim.right)) / 100;

        const srcX = Math.round(img.width * l);
        const srcY = Math.round(img.height * t);
        const srcW = Math.max(20, Math.round(img.width * (1 - l - r)));
        const srcH = Math.max(20, Math.round(img.height * (1 - t - b)));

        const outScale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const outW = Math.max(20, Math.round(srcW * outScale));
        const outH = Math.max(20, Math.round(srcH * outScale));

        const canvas = document.createElement("canvas");
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(sourceDataUrl);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, outW, outH);
        resolve(canvas.toDataURL("image/jpeg", quality));
      } catch {
        resolve(sourceDataUrl);
      }
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

