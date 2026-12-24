'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import {
  X,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Pause,
  Play,
} from 'lucide-react';
import { prefersReducedMotion } from '@/lib/motion';
import styles from './DomeGallery.module.css';

export interface GalleryPhoto {
  src: string;
  alt?: string;
  title?: string;
  desc?: string;
  location?: string;
}

function extractEventGroup(photo: GalleryPhoto): string {
  const title = (photo.title || '').trim();
  const colonIdx = title.indexOf(':');
  if (colonIdx > 0 && colonIdx <= 24) {
    return title.slice(0, colonIdx).trim();
  }
  return 'Highlights';
}

function getShortTitle(photo: GalleryPhoto): string {
  const title = (photo.title || 'Chapter Moment').trim();
  const colonIdx = title.indexOf(':');
  if (colonIdx > 0 && colonIdx <= 24) {
    const rest = title.slice(colonIdx + 1).trim();
    if (rest) return rest;
  }
  return title;
}

export const PhotoGrid: React.FC<{ photos: GalleryPhoto[] }> = ({ photos }) => {
  const [activeGroup, setActiveGroup] = useState<string>('All');
  const [activeIdx, setActiveIdx] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);
  const [isHoveringStage, setIsHoveringStage] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Derive clean event filter pills dynamically from photo titles
  const eventGroups = useMemo(() => {
    const counts = new Map<string, number>();
    photos.forEach((p) => {
      const g = extractEventGroup(p);
      counts.set(g, (counts.get(g) || 0) + 1);
    });
    if (counts.size <= 1) return [];
    return [
      { label: 'All', count: photos.length },
      ...Array.from(counts.entries()).map(([label, count]) => ({ label, count })),
    ];
  }, [photos]);

  const filteredPhotos = useMemo(() => {
    if (activeGroup === 'All' || eventGroups.length === 0) return photos;
    return photos.filter((p) => extractEventGroup(p) === activeGroup);
  }, [photos, activeGroup, eventGroups.length]);

  const safeIdx = filteredPhotos.length > 0 ? Math.min(activeIdx, filteredPhotos.length - 1) : 0;
  const currentPhoto = filteredPhotos[safeIdx];

  // Auto-advance every 4.5s unless paused, hovered, or lightbox is open
  useEffect(() => {
    if (!isAutoPlaying || isHoveringStage || lightboxOpen || filteredPhotos.length <= 1) return;
    if (prefersReducedMotion()) return;

    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % filteredPhotos.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [isAutoPlaying, isHoveringStage, lightboxOpen, filteredPhotos.length]);

  // Keep active thumbnail gently scrolled into view inside the filmstrip
  useEffect(() => {
    const el = thumbRefs.current[safeIdx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [safeIdx]);

  // Keyboard navigation when lightbox is open
  useEffect(() => {
    if (!lightboxOpen || filteredPhotos.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      if (e.key === 'ArrowRight') setActiveIdx((prev) => (prev + 1) % filteredPhotos.length);
      if (e.key === 'ArrowLeft')
        setActiveIdx((prev) => (prev - 1 + filteredPhotos.length) % filteredPhotos.length);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, filteredPhotos.length]);

  if (photos.length === 0 || !currentPhoto) return null;

  const goPrev = () => setActiveIdx((prev) => (prev - 1 + filteredPhotos.length) % filteredPhotos.length);
  const goNext = () => setActiveIdx((prev) => (prev + 1) % filteredPhotos.length);

  const activeNum = String(safeIdx + 1).padStart(2, '0');
  const totalNum = String(filteredPhotos.length).padStart(2, '0');

  return (
    <div className="select-none my-6 relative isolate z-0">
      <div className={styles.galleryShell}>
        {/* Top Bar: Event Filter Pills + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          {eventGroups.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {eventGroups.map(({ label, count }) => {
                const isSelected = activeGroup === label;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setActiveGroup(label);
                      setActiveIdx(0);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[11px] transition-all border ${
                      isSelected
                        ? 'bg-[#FBBF24]/15 border-[#FBBF24]/75 text-[#FDE68A] shadow-[0_0_16px_rgba(251,191,36,0.18)]'
                        : 'bg-[#120D1D]/80 border-white/10 text-[#A89DB5] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <span>{label}</span>
                    <span className="text-[10px] opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2 ml-auto">
            <span className="font-mono text-[11px] text-[#A89DB5] px-2.5 py-1 rounded-full bg-[#120D1D]/80 border border-white/10">
              <span className="text-amber-300">{activeNum}</span> / {totalNum}
            </span>
            {filteredPhotos.length > 1 && (
              <button
                type="button"
                onClick={() => setIsAutoPlaying((p) => !p)}
                aria-label={isAutoPlaying ? 'Pause slideshow' : 'Play slideshow'}
                className="p-1.5 rounded-full bg-[#120D1D]/80 border border-white/10 text-[#CFC5DC] hover:border-amber-400/50 hover:text-white transition-colors"
              >
                {isAutoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label="Inspect full photo"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#120D1D]/80 border border-white/10 text-[11px] font-mono text-[#CFC5DC] hover:border-amber-400/60 hover:text-white transition-colors"
            >
              <Maximize2 className="w-3 h-3 text-amber-400" />
              <span className="hidden sm:inline">Inspect</span>
            </button>
          </div>
        </div>

        {/* Main Cinema Spotlight Stage */}
        <div
          className={`${styles.stageFrame} group cursor-pointer`}
          onMouseEnter={() => setIsHoveringStage(true)}
          onMouseLeave={() => setIsHoveringStage(false)}
          onClick={() => setLightboxOpen(true)}
        >
          {/* Blurred ambient backdrop for portrait/non-16:9 photos */}
          <Image
            key={`bg-${currentPhoto.src}`}
            src={currentPhoto.src}
            alt=""
            fill
            sizes="100vw"
            aria-hidden="true"
            className="object-cover scale-110 blur-2xl opacity-30 pointer-events-none"
          />

          {/* Crisp primary photo */}
          <Image
            key={currentPhoto.src}
            src={currentPhoto.src}
            alt={currentPhoto.alt || currentPhoto.title || 'Event photo'}
            fill
            sizes="(max-width: 768px) 100vw, 1024px"
            priority={safeIdx === 0}
            className={`object-contain ${styles.stageImage}`}
          />

          {/* Gradient & Caption Overlay */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#090511]/95 via-[#090511]/60 to-transparent p-4 sm:p-6 pt-12 flex items-end justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#2A1642]/90 border border-purple-500/40 text-amber-300">
                  {extractEventGroup(currentPhoto)}
                </span>
                {currentPhoto.location && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono text-[#CFC5DC]">
                    <MapPin className="w-3 h-3 text-amber-400" />
                    {currentPhoto.location}
                  </span>
                )}
              </div>
              <h4 className="text-sm sm:text-lg font-bold text-white truncate">
                {getShortTitle(currentPhoto)}
              </h4>
            </div>

            {filteredPhotos.length > 1 && (
              <div
                className="flex items-center gap-1.5 shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Previous photo"
                  className="p-2 rounded-full bg-[#120D1D]/85 border border-white/15 text-white hover:border-amber-400/70 hover:bg-[#1F1530] transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Next photo"
                  className="p-2 rounded-full bg-[#120D1D]/85 border border-white/15 text-white hover:border-amber-400/70 hover:bg-[#1F1530] transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Thumbnail Filmstrip */}
        {filteredPhotos.length > 1 && (
          <div className={`${styles.thumbStrip} mt-3`}>
            {filteredPhotos.map((photo, idx) => {
              const isActive = idx === safeIdx;
              return (
                <button
                  key={`${photo.src}-${idx}`}
                  ref={(el) => {
                    thumbRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  aria-label={photo.title || `View photo ${idx + 1}`}
                  className={`${styles.thumbCard} ${isActive ? styles.thumbCardActive : ''}`}
                >
                  <Image
                    src={photo.src}
                    alt={photo.alt || photo.title || 'Thumbnail'}
                    fill
                    sizes="124px"
                    className="object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Inspect / Lightbox Modal (portaled to document.body) */}
      {lightboxOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
            onClick={() => setLightboxOpen(false)}
          >
            <div
              className="relative max-w-3xl w-full bg-[#120D1D] border border-amber-400/40 rounded-2xl overflow-hidden shadow-[0_0_50px_rgba(255,153,0,0.22)] p-4 sm:p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close photo preview"
                className="absolute top-4 right-4 z-10 p-2 rounded-full bg-[#1F1530] border border-white/10 text-[#A89DB5] hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-black">
                <Image
                  src={currentPhoto.src}
                  alt={currentPhoto.alt || currentPhoto.title || 'Selected photo'}
                  fill
                  sizes="(max-width: 768px) 100vw, 768px"
                  className="object-contain"
                />
              </div>

              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#2A1642] border border-purple-500/40 text-amber-300">
                      {extractEventGroup(currentPhoto)}
                    </span>
                    <span className="text-[10px] font-mono text-[#A89DB5]">
                      {activeNum} / {totalNum}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    {currentPhoto.title || 'Student Builder Event'}
                  </h3>
                  {currentPhoto.desc && (
                    <p className="text-xs text-[#A89DB5] leading-relaxed">{currentPhoto.desc}</p>
                  )}
                  {currentPhoto.location && (
                    <p className="text-xs font-mono text-amber-300 flex items-center gap-1.5 pt-1">
                      <MapPin className="w-3.5 h-3.5 text-amber-400" />
                      <span>{currentPhoto.location}</span>
                    </p>
                  )}
                </div>

                {filteredPhotos.length > 1 && (
                  <div className="flex items-center gap-1.5 shrink-0 pt-1">
                    <button
                      type="button"
                      aria-label="Previous photo"
                      onClick={goPrev}
                      className="p-2 rounded-lg bg-[#1F1530] border border-white/10 text-[#CFC5DC] hover:border-amber-400/50 hover:text-white transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      onClick={goNext}
                      className="p-2 rounded-lg bg-[#1F1530] border border-white/10 text-[#CFC5DC] hover:border-amber-400/50 hover:text-white transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
