import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Image as ImageIcon,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge } from 'src/components/ui/badge';
import {
  getDriveImageUrl,
  getDriveVideoPreviewUrl,
  getDriveViewUrl,
} from 'src/lib/media-utils';
import { fmtShortDate } from 'src/lib/kawal-logic';

export interface LightboxMediaItem {
  id: string;
  label: string;
  mediaType: 'image' | 'video';
  driveFileId?: string | null;
  previewUrl?: string | null;
  driveUrl?: string | null;
  createdAt?: string | null;
}

interface MediaLightboxProps {
  items: LightboxMediaItem[];
  open: boolean;
  initialIndex?: number;
  onClose: () => void;
}

export function MediaLightbox({
  items,
  open,
  initialIndex = 0,
  onClose,
}: MediaLightboxProps) {
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (open) {
      setIndex(Math.max(0, Math.min(initialIndex, Math.max(0, items.length - 1))));
      setZoom(1);
      setRotation(0);
    }
  }, [open, initialIndex, items.length]);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
  }, [index]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && items.length > 1) {
        setIndex((i) => (i + 1) % items.length);
      } else if (e.key === 'ArrowLeft' && items.length > 1) {
        setIndex((i) => (i - 1 + items.length) % items.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, items.length, onClose]);

  if (!open || items.length === 0) return null;

  const current = items[Math.min(index, items.length - 1)];
  const isVideo = current.mediaType === 'video';
  const imageSrc =
    current.previewUrl || (current.driveFileId ? getDriveImageUrl(current.driveFileId, 1600) : '');
  const videoEmbedSrc = current.driveFileId
    ? getDriveVideoPreviewUrl(current.driveFileId)
    : current.previewUrl || '';
  const isDirectLocalVideo = Boolean(!current.driveFileId && current.previewUrl);
  const externalUrl =
    current.driveUrl || (current.driveFileId ? getDriveViewUrl(current.driveFileId) : '');

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${current.label}`}
      className="fixed inset-0 z-[100] pointer-events-auto bg-black/90 backdrop-blur-sm flex flex-col select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      {/* Top Bar */}
      <div
        className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 bg-black/50 border-b border-white/10 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Badge variant={isVideo ? 'lightWarning' : 'lightPrimary'} className="text-[10.5px] shrink-0">
            {isVideo ? 'VIDEO' : 'FOTO'}
          </Badge>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{current.label}</div>
            <div className="text-[11px] text-white/65 font-mono">
              {index + 1} / {items.length}
              {current.createdAt ? ` • ${fmtShortDate(current.createdAt)}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isVideo && (
            <>
              <button
                type="button"
                title="Perkecil"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                disabled={zoom <= 1}
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="hidden sm:inline-block text-xs font-mono w-10 text-center text-white/80">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                title="Perbesar"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                disabled={zoom >= 3}
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Putar 90°"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                <RotateCw className="h-4 w-4" />
              </button>
            </>
          )}
          {externalUrl && (
            <a
              href={externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Buka di Google Drive"
              className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Drive</span>
            </a>
          )}
          <button
            type="button"
            aria-label="Tutup Lightbox"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="w-9 h-9 rounded-lg bg-white/15 hover:bg-error text-white flex items-center justify-center transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Stage */}
      <div
        className="flex-1 relative flex items-center justify-center overflow-hidden p-4 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        {items.length > 1 && (
          <button
            type="button"
            aria-label="Media sebelumnya"
            onClick={() => setIndex((i) => (i - 1 + items.length) % items.length)}
            className="absolute left-3 sm:left-5 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-primary text-white flex items-center justify-center border border-white/15 transition-colors"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div className="w-full h-full flex items-center justify-center overflow-auto">
          {isVideo ? (
            isDirectLocalVideo ? (
              <video
                src={videoEmbedSrc}
                controls
                autoPlay
                className="max-h-full max-w-full rounded-xl shadow-2xl bg-black"
              />
            ) : (
              <iframe
                src={videoEmbedSrc}
                title={current.label}
                allow="autoplay; fullscreen"
                className="w-full max-w-4xl aspect-video rounded-xl border border-white/15 bg-black shadow-2xl"
              />
            )
          ) : (
            <img
              src={imageSrc}
              alt={current.label}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
              }}
              className="max-h-full max-w-full object-contain rounded-lg transition-transform duration-200 shadow-2xl"
            />
          )}
        </div>

        {items.length > 1 && (
          <button
            type="button"
            aria-label="Media berikutnya"
            onClick={() => setIndex((i) => (i + 1) % items.length)}
            className="absolute right-3 sm:right-5 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-primary text-white flex items-center justify-center border border-white/15 transition-colors"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip */}
      {items.length > 1 && (
        <div
          className="px-4 py-3 bg-black/60 border-t border-white/10 flex items-center justify-center gap-2 overflow-x-auto shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {items.map((it, idx) => {
            const active = idx === index;
            const thumbSrc =
              it.mediaType === 'image'
                ? it.previewUrl || (it.driveFileId ? getDriveImageUrl(it.driveFileId, 240) : '')
                : '';
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => setIndex(idx)}
                title={it.label}
                className={`relative w-14 h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all flex items-center justify-center bg-white/10 ${
                  active
                    ? 'border-primary ring-2 ring-primary/50 scale-105'
                    : 'border-white/15 opacity-65 hover:opacity-100'
                }`}
              >
                {thumbSrc ? (
                  <img src={thumbSrc} alt={it.label} className="w-full h-full object-cover" />
                ) : it.mediaType === 'video' ? (
                  <Film className="h-5 w-5 text-warning" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-white/70" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * Grid thumbnail eviden siap pakai untuk Drawer Monitoring, Inbox HD, dan Inbox Review SA/OC3/TIF/TSEL.
 */
export function EvidenceThumbnailGrid({
  items,
  emptyText = 'Belum ada eviden terunggah.',
}: {
  items: LightboxMediaItem[];
  emptyText?: string;
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  if (items.length === 0) {
    return <div className="text-xs text-muted-foreground">{emptyText}</div>;
  }

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {items.map((it, idx) => {
          const thumbSrc =
            it.mediaType === 'image'
              ? it.previewUrl || (it.driveFileId ? getDriveImageUrl(it.driveFileId, 400) : '')
              : '';
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => setOpenIdx(idx)}
              className="group relative aspect-[4/3] rounded-lg overflow-hidden border border-border bg-muted text-left hover:border-primary transition-all"
            >
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt={it.label}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-muted-foreground">
                  <Film className="h-6 w-6 text-warning" />
                  <span className="text-[10px] font-semibold">VIDEO</span>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2 py-1.5">
                <div className="text-[10px] font-semibold text-white truncate">{it.label}</div>
              </div>
            </button>
          );
        })}
      </div>

      <MediaLightbox
        items={items}
        open={openIdx !== null}
        initialIndex={openIdx ?? 0}
        onClose={() => setOpenIdx(null)}
      />
    </>
  );
}
