import React from 'react';
import { Sliders, Trash2, Expand } from 'lucide-react';
import { GalleryItem } from '../types';
import { LazyImage } from './LazyImage';

export interface GalleryItemCardProps {
  item: GalleryItem;
  tags: ('Recent' | 'Featured' | 'Client Favorites')[];
  categoryLabel: string;
  cardStyle: string;
  currentTheme?: 'normal' | 'mono' | 'light';
  isAuthorized: boolean;
  priority?: boolean;
  onPreview: (item: GalleryItem) => void;
  onEdit: (item: GalleryItem) => void;
  onDelete: (item: GalleryItem) => void;
}

const formatDisplayDate = (dateStr?: string): string => {
  if (!dateStr) return '';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

export const GalleryItemCard = React.memo<GalleryItemCardProps>(
  ({
    item,
    tags,
    categoryLabel,
    cardStyle,
    currentTheme = 'light',
    isAuthorized,
    priority = false,
    onPreview,
    onEdit,
    onDelete,
  }) => {
    const primaryTag = tags[0];
    const shortCamera = item.cameraInfo
      ? item.cameraInfo.split('•')[0].trim()
      : 'Nikon Z Series';

    const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onPreview(item);
      }
    };

    return (
      <article
        role="button"
        tabIndex={0}
        onClick={() => onPreview(item)}
        onKeyDown={handleKeyDown}
        aria-label={`View ${item.title} in full screen`}
        className={`gallery-card-opt group relative rounded-2xl overflow-hidden border ${cardStyle} flex flex-col cursor-pointer select-none transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-xl hover:border-[#FF5500]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5500] focus-visible:ring-offset-2 ${
          currentTheme === 'light'
            ? 'focus-visible:ring-offset-white'
            : 'focus-visible:ring-offset-zinc-950'
        }`}
      >
        {/* Media Frame (4:3 matches landscape wedding & event photography with balanced framing on all screens) */}
        <div
          className={`relative w-full aspect-[4/3] overflow-hidden ${
            currentTheme === 'light' ? 'bg-slate-100' : 'bg-zinc-900'
          }`}
        >
          <LazyImage
            src={item.imageUrl}
            alt={item.altText || item.title}
            priority={priority}
            isThumbnail={true}
            targetWidth={720}
            className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          />

          {/* Subtle top-bottom hover affordance scrim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-black/20 opacity-75 group-hover:opacity-90 transition-opacity duration-200"
          />

          {/* Subtle collection indicator (single crisp label when present, no cluttered badge stacks) */}
          {primaryTag && (
            <span className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded-md text-[10px] font-semibold tracking-wide bg-black/65 text-white backdrop-blur-sm">
              {primaryTag}
            </span>
          )}

          {/* Admin Quick Controls */}
          {isAuthorized && (
            <div
              className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onEdit(item)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[10px] tracking-wide px-2.5 py-1.5 rounded-lg shadow-md flex items-center gap-1 cursor-pointer transition-colors"
                aria-label={`Edit ${item.title}`}
              >
                <Sliders size={11} />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(item)}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] tracking-wide px-2.5 py-1.5 rounded-lg shadow-md flex items-center gap-1 cursor-pointer transition-colors"
                aria-label={`Delete ${item.title}`}
              >
                <Trash2 size={11} />
                <span>Del</span>
              </button>
            </div>
          )}

          {/* Expand affordance on hover (desktop) */}
          {!isAuthorized && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 backdrop-blur-sm"
            >
              <Expand size={14} />
            </div>
          )}

          {/* Clean bottom title overlay directly inside the photo scrim for strong editorial presence */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-3.5 sm:p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-300/95 mb-1">
              <span className="truncate">{categoryLabel}</span>
              {item.date && (
                <>
                  <span aria-hidden="true" className="text-white/50">·</span>
                  <span className="text-white/80 whitespace-nowrap tabular-nums">
                    {formatDisplayDate(item.date)}
                  </span>
                </>
              )}
            </div>
            <h3 className="text-sm sm:text-[15px] font-bold text-white leading-snug line-clamp-2 drop-shadow-xs">
              {item.title}
            </h3>
          </div>
        </div>

        {/* Clean Unboxed Footer Metadata Strip (always legible, never clips or overlaps) */}
        <div
          className={`px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-2 text-xs border-t ${
            currentTheme === 'light'
              ? 'bg-white border-slate-100 text-slate-600'
              : currentTheme === 'mono'
                ? 'bg-zinc-950 border-zinc-800/80 text-zinc-400'
                : 'bg-zinc-950/80 border-white/5 text-slate-400'
          }`}
        >
          <span className="truncate font-mono text-[11px]" title={item.cameraInfo}>
            {shortCamera}
          </span>
          <span className="text-[11px] font-semibold text-[#FF5500] whitespace-nowrap shrink-0 group-hover:underline">
            Inspect
          </span>
        </div>
      </article>
    );
  }
);

GalleryItemCard.displayName = 'GalleryItemCard';
