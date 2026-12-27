import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import { Search, X, Plus } from 'lucide-react';
import { GalleryItem } from '../types';
import { GalleryItemCard } from './GalleryItemCard';
import { LOCAL_GALLERY_ASSETS, prewarmGalleryImages } from '../utils/galleryImageResolver';

export type GalleryTagFilter = 'all' | 'Recent' | 'Featured' | 'Client Favorites';

const GALLERY_CATEGORIES = [
  { id: 'all', label: 'All Projects' },
  { id: 'wedding', label: 'Wedding' },
  { id: 'bridal_portraits', label: 'Bridal' },
  { id: 'pre_wedding', label: 'Pre-Wedding' },
  { id: 'haldi', label: 'Haldi' },
  { id: 'mehendi', label: 'Mehendi' },
  { id: 'reception', label: 'Reception' },
  { id: 'engagement', label: 'Engagement' },
  { id: 'groom_portraits', label: 'Groom' },
  { id: 'couple_portraits', label: 'Couple' },
  { id: 'candid_moments', label: 'Candid' },
  { id: 'family_photos', label: 'Family' },
  { id: 'corporate', label: 'Corporate' },
  { id: 'party', label: 'Events' },
  { id: 'custom', label: 'Outdoor' },
] as const;

const COLLECTION_FILTERS: ReadonlyArray<{ id: GalleryTagFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'Recent', label: 'Recent' },
  { id: 'Featured', label: 'Featured' },
  { id: 'Client Favorites', label: 'Favorites' },
];

const INITIAL_RENDER_BATCH = 12;
const EXPAND_BATCH_SIZE = 12;

export interface GallerySectionProps {
  galleryItems: GalleryItem[];
  filteredItems: GalleryItem[];
  isGalleryLoading: boolean;
  galleryTagsMap: Map<string, ('Recent' | 'Featured' | 'Client Favorites')[]>;
  galleryCategoryCounts: Record<string, number>;
  activeGalleryFilter: string;
  setActiveGalleryFilter: (filter: string) => void;
  activeGalleryTagFilter: GalleryTagFilter;
  setActiveGalleryTagFilter: (filter: GalleryTagFilter) => void;
  gallerySearchQuery: string;
  setGallerySearchQuery: (query: string) => void;
  getCategoryLabel: (category: string) => string;
  currentTheme: 'normal' | 'mono' | 'light';
  taglineClass: string;
  cardStyle: string;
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
    galleryTagsMap,
    galleryCategoryCounts,
    activeGalleryFilter,
    setActiveGalleryFilter,
    activeGalleryTagFilter,
    setActiveGalleryTagFilter,
    gallerySearchQuery,
    setGallerySearchQuery,
    getCategoryLabel,
    currentTheme,
    taglineClass,
    cardStyle,
    isAuthorized,
    onPreview,
    onEdit,
    onDelete,
    onAddNew,
  }) => {
    // Progressive auto-expanding batch count: renders all up to 36 immediately,
    // and smoothly auto-expands large collections (hundreds of photos) without manual clicks or frame drops
    const [renderCount, setRenderCount] = useState(INITIAL_RENDER_BATCH);
    const sentinelRef = useRef<HTMLDivElement>(null);

    // Defer search filtering rendering so typing stays silky-smooth at 60fps
    const deferredItems = useDeferredValue(filteredItems);

    // Reset render window cleanly when active filters shrink or change
    useEffect(() => {
      setRenderCount(Math.min(deferredItems.length || INITIAL_RENDER_BATCH, INITIAL_RENDER_BATCH));
    }, [activeGalleryFilter, activeGalleryTagFilter, gallerySearchQuery, deferredItems.length]);

    // Prewarm only the immediate visible + next batch (avoids saturating bandwidth on slow connections)
    useEffect(() => {
      if (deferredItems.length > 0) {
        const end = Math.min(renderCount + 8, 24);
        prewarmGalleryImages(deferredItems.slice(0, end), 800);
      }
    }, [deferredItems, renderCount]);

    // Smoothly expand large collections as the user scrolls near the bottom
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
        { rootMargin: '900px 0px', threshold: 0.01 }
      );
      observer.observe(el);

      return () => observer.disconnect();
    }, [renderCount, deferredItems.length]);

    const visibleItems = useMemo(
      () => deferredItems.slice(0, renderCount),
      [deferredItems, renderCount]
    );

    const visibleCategories = useMemo(
      () =>
        GALLERY_CATEGORIES.filter(
          (f) =>
            f.id === 'all' ||
            (galleryCategoryCounts[f.id] || 0) > 0 ||
            activeGalleryFilter === f.id ||
            isAuthorized
        ),
      [galleryCategoryCounts, activeGalleryFilter, isAuthorized]
    );

    const hasActiveFilters =
      activeGalleryFilter !== 'all' ||
      activeGalleryTagFilter !== 'all' ||
      gallerySearchQuery.trim() !== '';

    const handleResetFilters = () => {
      setActiveGalleryFilter('all');
      setActiveGalleryTagFilter('all');
      setGallerySearchQuery('');
    };

    const handleAddClick = () => {
      onAddNew(
        activeGalleryFilter === 'all' ? 'wedding' : activeGalleryFilter,
        LOCAL_GALLERY_ASSETS.bridalChadarEntry
      );
    };

    return (
      <section
        key="gallery"
        aria-label="Curated Client Portfolio Gallery"
        className="space-y-6 sm:space-y-8 text-left"
      >
        {/* Editorial Header + Quick Search */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200/70 dark:border-white/10">
          <div className="space-y-1.5 max-w-2xl">
            <p className={`text-xs font-semibold tracking-wide ${taglineClass}`}>
              Pixel Frame · Curated Photography Archive
            </p>
            <h1
              className={`text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-balance ${
                currentTheme === 'light' ? 'text-slate-900' : 'text-white'
              }`}
            >
              Curated Client Portfolios
            </h1>
            <p
              className={`text-sm leading-relaxed ${
                currentTheme === 'light' ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              Explore wedding rituals, bridal portraits, pre-wedding sessions, and corporate highlights captured across Guwahati and Assam. Select any frame to inspect full details.
            </p>
          </div>

          {/* Search + Live Count */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search
                size={15}
                className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 ${
                  currentTheme === 'light' ? 'text-slate-400' : 'text-zinc-500'
                }`}
              />
              <input
                type="search"
                value={gallerySearchQuery}
                onChange={(e) => setGallerySearchQuery(e.target.value)}
                placeholder="Search events, titles, lens..."
                aria-label="Search gallery photos"
                className={`w-full min-h-[42px] pl-10 pr-9 py-2 rounded-xl text-sm border outline-none transition-colors ${
                  currentTheme === 'light'
                    ? 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-brand'
                    : 'bg-zinc-900/80 border-white/10 text-white placeholder:text-zinc-500 focus:border-brand'
                }`}
              />
              {gallerySearchQuery && (
                <button
                  type="button"
                  onClick={() => setGallerySearchQuery('')}
                  aria-label="Clear search"
                  className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer ${
                    currentTheme === 'light'
                      ? 'text-slate-400 hover:text-slate-700'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div
              className={`flex items-center justify-between sm:justify-center gap-2 px-3.5 min-h-[42px] rounded-xl border text-xs font-medium whitespace-nowrap tabular-nums ${
                currentTheme === 'light'
                  ? 'bg-slate-50 border-slate-200 text-slate-600'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              <span>
                Showing{' '}
                <strong className={currentTheme === 'light' ? 'text-slate-900' : 'text-white'}>
                  {filteredItems.length}
                </strong>{' '}
                of {galleryItems.length}
              </span>
            </div>
          </div>
        </div>

        {/* Responsive Category Filter Ribbon */}
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="Filter gallery by category"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible -mx-1 px-1"
          >
            {visibleCategories.map((filter) => {
              const count = galleryCategoryCounts[filter.id] || 0;
              const isActive = activeGalleryFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveGalleryFilter(filter.id)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 border transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    isActive
                      ? 'bg-brand text-white border-brand shadow-sm'
                      : currentTheme === 'light'
                        ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                        : 'bg-zinc-900/60 text-slate-300 border-white/10 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  <span>{filter.label}</span>
                  <span
                    className={`text-[11px] tabular-nums ${
                      isActive
                        ? 'text-white/85'
                        : currentTheme === 'light'
                          ? 'text-slate-400'
                          : 'text-zinc-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Collection Segmented Control + Active Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
              <span
                className={`text-xs font-medium mr-1 whitespace-nowrap shrink-0 ${
                  currentTheme === 'light' ? 'text-slate-500' : 'text-zinc-400'
                }`}
              >
                Collection:
              </span>
              <div
                className={`inline-flex items-center gap-1 p-1 rounded-xl border ${
                  currentTheme === 'light'
                    ? 'bg-slate-100/90 border-slate-200'
                    : 'bg-zinc-900/80 border-white/10'
                }`}
              >
                {COLLECTION_FILTERS.map((tagFilter) => {
                  const isActive = activeGalleryTagFilter === tagFilter.id;
                  return (
                    <button
                      key={tagFilter.id}
                      type="button"
                      onClick={() => setActiveGalleryTagFilter(tagFilter.id)}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                        isActive
                          ? currentTheme === 'light'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'bg-brand text-white shadow-xs'
                          : currentTheme === 'light'
                            ? 'text-slate-600 hover:text-slate-900'
                            : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tagFilter.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-semibold text-brand hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        {/* Responsive Photo Grid — all available photos load smoothly and progressively together */}
        {isGalleryLoading && galleryItems.length === 0 ? (
          <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 lg:gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={`gallery-sk-${i}`}
                className={`rounded-2xl border overflow-hidden ${
                  currentTheme === 'light'
                    ? 'bg-white border-slate-200'
                    : 'bg-zinc-900/60 border-white/10'
                }`}
              >
                <div className="aspect-[4/3] gallery-shimmer bg-slate-200/70 dark:bg-zinc-800/80" />
                <div className="p-3.5 space-y-2">
                  <div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-zinc-800" />
                  <div className="h-2.5 w-1/2 rounded bg-slate-100 dark:bg-zinc-800/60" />
                </div>
              </div>
            ))}
          </div>
        ) : deferredItems.length === 0 ? (
          <div
            className={`py-16 px-6 text-center rounded-2xl border border-dashed flex flex-col items-center gap-3 ${
              currentTheme === 'light'
                ? 'bg-slate-50 border-slate-300 text-slate-600'
                : 'bg-zinc-900/40 border-white/10 text-zinc-400'
            }`}
          >
            <p className="text-sm font-semibold">
              No photos match your current filter selection.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleResetFilters}
                className={`px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                  currentTheme === 'light'
                    ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-100'
                    : 'bg-white/5 border-white/10 text-white hover:bg-white/10'
                }`}
              >
                Show All Photos
              </button>
              {isAuthorized && (
                <button
                  type="button"
                  onClick={handleAddClick}
                  className="bg-brand hover:bg-brand-hover text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} /> Add First Showcase
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 lg:gap-6">
              {visibleItems.map((item, idx) => (
                <GalleryItemCard
                  key={item.id}
                  item={item}
                  tags={galleryTagsMap.get(item.id) || []}
                  categoryLabel={getCategoryLabel(item.category)}
                  cardStyle={cardStyle}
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
                  className={`group rounded-2xl overflow-hidden min-h-[240px] border-2 border-dashed flex flex-col items-center justify-center gap-2 p-6 cursor-pointer transition-colors ${
                    currentTheme === 'light'
                      ? 'border-slate-300 hover:border-brand hover:bg-slate-50 text-slate-600'
                      : 'border-white/15 hover:border-brand hover:bg-white/5 text-slate-300'
                  }`}
                >
                  <Plus size={26} className="text-brand" />
                  <span className="text-xs font-bold text-center">Add New Showcase</span>
                </button>
              )}
            </div>

            {/* Progressive reveal sentinel + clean Load More action */}
            {renderCount < deferredItems.length && (
              <div ref={sentinelRef} className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() =>
                    setRenderCount((prev) => Math.min(prev + EXPAND_BATCH_SIZE, deferredItems.length))
                  }
                  className={`min-h-[42px] px-5 py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer tabular-nums ${
                    currentTheme === 'light'
                      ? 'bg-white border-slate-200 text-slate-700 hover:border-brand hover:text-brand'
                      : 'bg-zinc-900/70 border-white/10 text-zinc-200 hover:border-brand hover:text-white'
                  }`}
                >
                  Load more photos ({deferredItems.length - renderCount} remaining)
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
