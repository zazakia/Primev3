/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Rasterizes an SVG string or data URL onto a canvas to produce a real image/png base64 Data URL.
 */
export function rasterizeSvgToPngDataUrl(
  svgDataUriOrString: string,
  width = 1000,
  height = 1350
): Promise<string> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(svgDataUriOrString);
      return;
    }

    let src = svgDataUriOrString;
    if (svgDataUriOrString.startsWith('<svg') || !svgDataUriOrString.startsWith('data:')) {
      src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgDataUriOrString)));
    } else if (
      svgDataUriOrString.startsWith('data:image/svg+xml') &&
      !svgDataUriOrString.includes(';base64,')
    ) {
      try {
        const commaIdx = svgDataUriOrString.indexOf(',');
        const content = decodeURIComponent(svgDataUriOrString.substring(commaIdx + 1));
        src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(content)));
      } catch {
        src = svgDataUriOrString;
      }
    }

    const img = new Image();
    const timer = setTimeout(() => {
      resolve(src);
    }, 1500);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || width;
        canvas.height = img.naturalHeight || height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const pngUrl = canvas.toDataURL('image/png', 0.95);
          resolve(pngUrl);
          return;
        }
      } catch (e) {
        console.warn('Canvas rasterization error:', e);
      }
      resolve(src);
    };

    img.onerror = (e) => {
      clearTimeout(timer);
      console.warn('Image load error during rasterization:', e);
      resolve(src);
    };

    img.src = src;
  });
}

/**
 * Compresses raster images to <= 1280px wide JPEG (0.72 quality) so document thumbnails stay well below
 * the 1 MB Firestore document ceiling while preserving legibility for verification.
 * Returns undefined for oversized non-image payloads (e.g., multi-page PDFs > 350KB) so Firestore writes succeed cleanly.
 */
export function compressDocumentPreviewForFirestore(
  dataUrl: string | undefined,
  mimeType: string | undefined
): Promise<string | undefined> {
  if (!dataUrl) return Promise.resolve(undefined);

  if (typeof window === 'undefined') {
    return Promise.resolve(dataUrl.length <= 350_000 ? dataUrl : undefined);
  }

  const normalizedMime = (mimeType || '').toLowerCase();
  const isImage =
    normalizedMime.startsWith('image/') ||
    dataUrl.startsWith('data:image/');

  if (!isImage) {
    // Keep compact previews only; skip giant binary PDF blobs to respect Firestore 1MB doc limit
    return Promise.resolve(dataUrl.length <= 350_000 ? dataUrl : undefined);
  }

  return new Promise((resolve) => {
    const img = new Image();
    const timeout = setTimeout(() => {
      resolve(dataUrl.length <= 350_000 ? dataUrl : undefined);
    }, 2500);

    img.onload = () => {
      clearTimeout(timeout);
      try {
        const maxWidth = 1280;
        const maxHeight = 1280;
        let { width, height } = img;
        if (!width || !height) {
          resolve(dataUrl.length <= 350_000 ? dataUrl : undefined);
          return;
        }

        const scale = Math.min(1, maxWidth / width, maxHeight / height);
        const targetW = Math.max(1, Math.round(width * scale));
        const targetH = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl.length <= 350_000 ? dataUrl : undefined);
          return;
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        let compressed = canvas.toDataURL('image/jpeg', 0.72);
        if (compressed.length > 350_000) {
          compressed = canvas.toDataURL('image/jpeg', 0.52);
        }
        resolve(compressed.length <= 450_000 ? compressed : undefined);
      } catch {
        resolve(dataUrl.length <= 350_000 ? dataUrl : undefined);
      }
    };

    img.onerror = () => {
      clearTimeout(timeout);
      resolve(dataUrl.length <= 350_000 ? dataUrl : undefined);
    };

    img.src = dataUrl;
  });
}
