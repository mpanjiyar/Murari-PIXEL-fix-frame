import React from 'react';
import { Sliders, Trash2 } from 'lucide-react';
import { GalleryItem } from '../types';
import { LazyImage } from './LazyImage';

export interface GalleryItemCardProps {
  item: GalleryItem;
  categoryLabel: string;
  currentTheme?: 'normal' | 'mono' | 'light';
  isAuthorized: boolean;
  priority?: boolean;
  eagerLoad?: boolean;
  onPreview: (item: GalleryItem) => void;
  onEdit: (item: GalleryItem) => void;
  onDelete: (item: GalleryItem) => void;
}

export const GalleryItemCard = React.memo<GalleryItemCardProps>(
  ({
    item,
    categoryLabel,
    currentTheme = 'light',
    isAuthorized,
    priority = false,
    eagerLoad = false,
    onPreview,
    onEdit,
    onDelete,
  }) => {
    const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onPreview(item);
      }
    };

    const isLight = currentTheme === 'light';

    return (
      <article
        role="button"
        tabIndex={0}
        onClick={() => onPreview(item)}
        onKeyDown={handleKeyDown}
        aria-label={`View ${categoryLabel} photo`}
        className={`gallery-card-opt group relative rounded-xl overflow-hidden border flex flex-col cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
          isLight
            ? 'bg-white border-slate-200 hover:border-slate-300'
            : currentTheme === 'mono'
              ? 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
              : 'bg-zinc-950 border-white/10 hover:border-white/25'
        }`}
      >
        {/* Fixed 4:3 frame eliminates layout shifts across all viewports */}
        <div
          className={`relative w-full aspect-[4/3] overflow-hidden ${
            isLight ? 'bg-slate-100' : 'bg-zinc-900'
          }`}
        >
          <LazyImage
            src={item.imageUrl}
            alt={categoryLabel}
            priority={priority}
            eagerLoad={eagerLoad}
            isThumbnail={true}
            targetWidth={800}
            className="w-full h-full object-cover object-center"
          />

          {/* Admin-only quick controls (hidden for visitors) */}
          {isAuthorized && (
            <div
              className="absolute top-2 right-2 z-20 flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onEdit(item)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer"
                aria-label={`Edit ${categoryLabel} photo`}
              >
                <Sliders size={11} />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(item)}
                className="bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer"
                aria-label={`Delete ${categoryLabel} photo`}
              >
                <Trash2 size={11} />
                <span>Del</span>
              </button>
            </div>
          )}
        </div>

        {/* Minimal single category label only */}
        <div
          className={`px-3 py-2 border-t text-left ${
            isLight
              ? 'border-slate-100 text-slate-700'
              : currentTheme === 'mono'
                ? 'border-zinc-800/80 text-zinc-300'
                : 'border-white/5 text-slate-200'
          }`}
        >
          <span className="block truncate text-xs sm:text-[13px] font-medium leading-tight">
            {categoryLabel}
          </span>
        </div>
      </article>
    );
  }
);

GalleryItemCard.displayName = 'GalleryItemCard';
