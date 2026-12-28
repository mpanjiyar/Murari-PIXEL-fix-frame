import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import { Plus } from 'lucide-react';
import { GalleryItem } from '../types';
import { GalleryItemCard } from './GalleryItemCard';
import { LOCAL_GALLERY_ASSETS, prewarmGalleryImages } from '../utils/galleryImageResolver';

export type GalleryTagFilter = 'all' | 'Recent' | 'Featured' | 'Client Favorites';

const INITIAL_RENDER_BATCH = 12;
const EXPAND_BATCH_SIZE = 12;

export interface GallerySectionProps {
  galleryItems: GalleryItem[];
  filteredItems: GalleryItem[];
  isGalleryLoading: boolean;
  galleryTagsMap?: Map<string, ('Recent' | 'Featured' | 'Client Favorites')[]>;
  galleryCategoryCounts: Record<string, number>;
  activeGalleryFilter: string;
  setActiveGalleryFilter: (filter: string) => void;
  activeGalleryTagFilter?: GalleryTagFilter;
  setActiveGalleryTagFilter?: (filter: GalleryTagFilter) => void;
  gallerySearchQuery?: string;
  setGallerySearchQuery?: (query: string) => void;
  getCategoryLabel: (category: string) => string;
  currentTheme: 'normal' | 'mono' | 'light';
  taglineClass?: string;
  cardStyle?: string;
  isAuthorized: boolean;
  onPreview: (item: GalleryItem) => void;
  onEdit: (item: GalleryItem) => void;
  onDelete: (item: GalleryItem) => void;
  onAddNew: (defaultCategory: string, defaultImage: string) => void;
}

export const GallerySection: React.FC<GallerySectionProps> = React.memo(
  ({
    galleryItems,
    filteredItems,
    isGalleryLoading,
    galleryCategoryCounts,
    activeGalleryFilter,
    setActiveGalleryFilter,
    getCategoryLabel,
    currentTheme,
    isAuthorized,
    onPreview,
    onEdit,
    onDelete,
    onAddNew,
  }) => {
    const [renderCount, setRenderCount] = useState(INITIAL_RENDER_BATCH);
    const sentinelRef = useRef<HTMLDivElement>(null);

    const deferredItems = useDeferredValue(filteredItems);
    const isLight = currentTheme === 'light';

    // Build clean category list containing only categories present in the gallery
    const availableCategories = useMemo(() => {
      const seen = new Set<string>();
      const list: Array<{ id: string; label: string; count: number }> = [];
      for (const item of galleryItems) {
        if (!item.category || seen.has(item.category)) continue;
        seen.add(item.category);
        list.push({
          id: item.category,
          label: getCategoryLabel(item.category),
          count: galleryCategoryCounts[item.category] || 0,
        });
      }
      return list;
    }, [galleryItems, galleryCategoryCounts, getCategoryLabel]);

    // Reset visible batch cleanly on category change
    useEffect(() => {
      setRenderCount(Math.min(deferredItems.length || INITIAL_RENDER_BATCH, INITIAL_RENDER_BATCH));
    }, [activeGalleryFilter, deferredItems.length]);

    // Prewarm only the immediate visible + small lookahead thumbnails at viewport-appropriate size
    useEffect(() => {
      if (deferredItems.length === 0 || typeof window === 'undefined') return;
      const tier: 480 | 800 = window.innerWidth < 768 ? 480 : 800;
      const end = Math.min(renderCount + 4, 16);
      prewarmGalleryImages(deferredItems.slice(0, end), tier);
    }, [deferredItems, renderCount]);

    // Auto-expand large galleries seamlessly as user scrolls
    useEffect(() => {
      if (renderCount >= deferredItems.length) return;
      const el = sentinelRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') return;

      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setRenderCount((prev) => Math.min(prev + EXPAND_BATCH_SIZE, deferredItems.length));
          }
        },
        { rootMargin: '700px 0px', threshold: 0.01 }
      );
      observer.observe(el);

      return () => observer.disconnect();
    }, [renderCount, deferredItems.length]);

    const visibleItems = useMemo(
      () => deferredItems.slice(0, renderCount),
      [deferredItems, renderCount]
    );

    const handleAddClick = () => {
      onAddNew(
        activeGalleryFilter === 'all' ? 'wedding' : activeGalleryFilter,
        LOCAL_GALLERY_ASSETS.bridalChadarEntry
      );
    };

    return (
      <section
        key="gallery"
        aria-label="Photo Gallery"
        className="space-y-4 sm:space-y-5 text-left"
      >
        {/* Minimal Header: Title + Photo Count */}
        <div
          className={`flex items-baseline justify-between gap-4 pb-3 border-b ${
            isLight ? 'border-slate-200' : 'border-white/10'
          }`}
        >
          <h1
            className={`text-2xl sm:text-3xl font-bold tracking-tight ${
              isLight ? 'text-slate-900' : 'text-white'
            }`}
          >
            Gallery
          </h1>
          <span
            className={`text-xs sm:text-sm font-medium tabular-nums whitespace-nowrap ${
              isLight ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            {filteredItems.length} {filteredItems.length === 1 ? 'photo' : 'photos'}
          </span>
        </div>

        {/* Clean Horizontal Category Filter Strip */}
        {availableCategories.length > 1 && (
          <nav
            aria-label="Photo categories"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            <button
              type="button"
              onClick={() => setActiveGalleryFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border ${
                activeGalleryFilter === 'all'
                  ? isLight
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-950 border-white'
                  : isLight
                    ? 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                    : 'bg-zinc-900 text-slate-300 border-white/10 hover:border-white/25'
              }`}
            >
              All
            </button>
            {availableCategories.map((cat) => {
              const isActive = activeGalleryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveGalleryFilter(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border ${
                    isActive
                      ? isLight
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-950 border-white'
                      : isLight
                        ? 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                        : 'bg-zinc-900 text-slate-300 border-white/10 hover:border-white/25'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* Responsive Photo Grid — lightweight static skeleton, zero layout shift */}
        {isGalleryLoading && galleryItems.length === 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={`gallery-sk-${i}`}
                className={`rounded-xl border overflow-hidden ${
                  isLight
                    ? 'bg-white border-slate-200'
                    : 'bg-zinc-950 border-white/10'
                }`}
              >
                <div className={`aspect-[4/3] ${isLight ? 'bg-slate-100' : 'bg-zinc-900'}`} />
                <div className="px-3 py-2.5">
                  <div className={`h-3 w-1/2 rounded ${isLight ? 'bg-slate-200' : 'bg-zinc-800'}`} />
                </div>
              </div>
            ))}
          </div>
        ) : deferredItems.length === 0 ? (
          <div
            className={`py-14 px-6 text-center rounded-xl border border-dashed flex flex-col items-center gap-3 ${
              isLight
                ? 'bg-slate-50 border-slate-300 text-slate-600'
                : 'bg-zinc-950 border-white/10 text-zinc-400'
            }`}
          >
            <p className="text-sm font-medium">No photos in this category.</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {activeGalleryFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setActiveGalleryFilter('all')}
                  className={`px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                    isLight
                      ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-100'
                      : 'bg-white/5 border-white/10 text-white hover:bg-white/10'
                  }`}
                >
                  Show All
                </button>
              )}
              {isAuthorized && (
                <button
                  type="button"
                  onClick={handleAddClick}
                  className="bg-brand hover:bg-brand-hover text-white px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} /> Add Photo
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
              {visibleItems.map((item, idx) => (
                <GalleryItemCard
                  key={item.id}
                  item={item}
                  categoryLabel={getCategoryLabel(item.category)}
                  currentTheme={currentTheme}
                  isAuthorized={isAuthorized}
                  priority={idx < 4}
                  eagerLoad={idx < 8}
                  onPreview={onPreview}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              ))}

              {isAuthorized && (
                <button
                  type="button"
                  onClick={handleAddClick}
                  className={`rounded-xl overflow-hidden min-h-[160px] aspect-[4/3] border-2 border-dashed flex flex-col items-center justify-center gap-1.5 p-4 cursor-pointer ${
                    isLight
                      ? 'border-slate-300 hover:border-brand text-slate-600'
                      : 'border-white/15 hover:border-brand text-slate-300'
                  }`}
                >
                  <Plus size={22} className="text-brand" />
                  <span className="text-xs font-semibold">Add Photo</span>
                </button>
              )}
            </div>

            {renderCount < deferredItems.length && (
              <div ref={sentinelRef} className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setRenderCount((prev) => Math.min(prev + EXPAND_BATCH_SIZE, deferredItems.length))
                  }
                  className={`px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer tabular-nums ${
                    isLight
                      ? 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      : 'bg-zinc-900 border-white/10 text-zinc-200 hover:border-white/25'
                  }`}
                >
                  Load more ({deferredItems.length - renderCount})
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
);

GallerySection.displayName = 'GallerySection';
