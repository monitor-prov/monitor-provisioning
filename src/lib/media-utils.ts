export const MAX_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB (aman untuk Base64 Edge Function, Drive & Telegram)
export const MAX_IMAGE_DIMENSION = 1024;
export const DEFAULT_IMAGE_QUALITY = 0.70;

export interface CompressedMediaResult {
  base64: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  mediaType: 'image' | 'video';
  previewObjectUrl: string;
}

export function getDriveImageUrl(fileId?: string | null, width = 1600): string {
  if (!fileId) return '';
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${width}`;
}

export function getDriveVideoPreviewUrl(fileId?: string | null): string {
  if (!fileId) return '';
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

export function getDriveViewUrl(fileId?: string | null): string {
  if (!fileId) return '';
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function fileToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file media.'));
    reader.readAsDataURL(blob);
  });
}

function stripDataUrlPrefix(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx !== -1 ? dataUrl.slice(idx + 1) : dataUrl;
}

/**
 * Kompres foto kamera HP (resize maks 1280px, JPEG 76%) sebelum dikirim ke Google Drive & Telegram.
 * Mengubah 10 foto (~45 MB) menjadi total ~2-3 MB agar upload di sinyal lapangan sangat cepat.
 */
export async function compressImageForUpload(
  file: File,
  customFileName?: string,
): Promise<CompressedMediaResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File harus berupa gambar (JPG/PNG/WEBP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat pratinjau gambar.'));
      el.src = objectUrl;
    });

    let { width, height } = img;
    if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
      const scale = MAX_IMAGE_DIMENSION / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung kompresi gambar Canvas.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const compressedBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('Gagal mengompresi gambar.'));
        },
        'image/jpeg',
        DEFAULT_IMAGE_QUALITY,
      );
    });

    const dataUrl = await fileToDataUrl(compressedBlob);
    const safeBase = (customFileName || file.name.replace(/\.[^.]+$/, '')).replace(
      /[^A-Za-z0-9_-]+/g,
      '_',
    );

    return {
      base64: stripDataUrlPrefix(dataUrl),
      mimeType: 'image/jpeg',
      fileName: `${safeBase}.jpg`,
      sizeBytes: compressedBlob.size,
      mediaType: 'image',
      previewObjectUrl: URL.createObjectURL(compressedBlob),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareVideoForUpload(
  file: File,
  customFileName?: string,
): Promise<CompressedMediaResult> {
  if (!file.type.startsWith('video/')) {
    throw new Error('File harus berupa video (MP4/MOV/WEBM).');
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error(
      `Ukuran video (${formatBytes(file.size)}) melebihi batas 15 MB. Rekam lebih singkat agar lancar dikirim.`,
    );
  }
  const dataUrl = await fileToDataUrl(file);
  const ext = file.name.split('.').pop()?.toLowerCase() || 'mp4';
  const safeBase = (customFileName || file.name.replace(/\.[^.]+$/, '')).replace(
    /[^A-Za-z0-9_-]+/g,
    '_',
  );
  return {
    base64: stripDataUrlPrefix(dataUrl),
    mimeType: file.type || 'video/mp4',
    fileName: `${safeBase}.${ext}`,
    sizeBytes: file.size,
    mediaType: 'video',
    previewObjectUrl: URL.createObjectURL(file),
  };
}

/**
 * Menghitung jarak antara 2 koordinat GPS (dalam meter) menggunakan rumus Haversine.
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Konversi koordinat GPS ke alamat teks menggunakan OpenStreetMap Nominatim (gratis).
 */
export async function reverseGeocodeCoords(lat: number, lng: number): Promise<string> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat,
    )}&lon=${encodeURIComponent(lng)}&accept-language=id`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) return '';
    const data = (await resp.json()) as { display_name?: string };
    return String(data.display_name || '').trim();
  } catch {
    return '';
  }
}
