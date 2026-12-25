'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { X, MapPin, ChevronLeft, ChevronRight } from 'lucide-react';
import { GalleryPhoto, resolveEventName, resolveShortTitle } from './types';

// Shared by the main photo and the hidden prev/next preloads, so both resolve to the same optimized file
const PHOTO_SIZES = '(max-width: 768px) 100vw, 900px';

interface GalleryLightboxPortalProps {
  photos: GalleryPhoto[];
  selectedIndex: number | null;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}

export const GalleryLightboxPortal: React.FC<GalleryLightboxPortalProps> = ({
  photos,
  selectedIndex,
  onClose,
  onChangeIndex,
}) => {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const loadedCacheRef = useRef<Set<string>>(new Set());
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isOpen = mounted && selectedIndex !== null && photos[selectedIndex] !== undefined;

  useEffect(() => {
    if (!isOpen) {
      setVisible(false);
      return;
    }
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || selectedIndex === null) return;
    const el = thumbRefs.current[selectedIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [isOpen, selectedIndex]);

  // Move focus into the dialog on open, and back to whatever opened it on close
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => opener?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevTouchAction = document.body.style.touchAction;

    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.touchAction = prevTouchAction;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || selectedIndex === null) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onChangeIndex((selectedIndex + 1) % photos.length);
      if (e.key === 'ArrowLeft') onChangeIndex((selectedIndex - 1 + photos.length) % photos.length);
      if (e.key === 'Tab') {
        // Every focusable element in the dialog is a button
        const buttons = dialogRef.current?.querySelectorAll('button');
        if (!buttons?.length) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        const active = document.activeElement;
        const isOutside = !dialogRef.current?.contains(active);
        if (isOutside || active === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, selectedIndex, photos.length, onClose, onChangeIndex]);

  if (!isOpen || selectedIndex === null) return null;

  const photo = photos[selectedIndex];
  const eventName = resolveEventName(photo);
  const shortTitle = resolveShortTitle(photo);
  const currentNum = String(selectedIndex + 1).padStart(2, '0');
  const totalNum = String(photos.length).padStart(2, '0');
  const adjacentIndexes = [
    ...new Set([
      (selectedIndex - 1 + photos.length) % photos.length,
      (selectedIndex + 1) % photos.length,
    ]),
  ].filter((idx) => idx !== selectedIndex);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={photo.title || 'Photo preview'}
      className={`fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-[#05030A]/90 backdrop-blur-xl overscroll-contain transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      onClick={onClose}
    >
      <div
        className={`relative w-full max-w-4xl overflow-hidden rounded-3xl border border-white/12 bg-[#0C0816]/95 shadow-[0_30px_100px_rgba(0,0,0,0.85),0_0_60px_rgba(126,34,206,0.18)] transition-all duration-300 ease-out ${
          visible ? 'scale-100 translate-y-0 opacity-100' : 'scale-95 translate-y-3 opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Full-Bleed Cinema Photo Stage */}
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#06030C]">
          {/* Ambient blurred background for portrait shots */}
          <Image
            src={photo.src}
            alt=""
            fill
            sizes="64px"
            aria-hidden="true"
            className="object-cover scale-110 blur-3xl opacity-35 pointer-events-none"
          />

          <Image
            key={photo.src}
            src={photo.src}
            alt={photo.alt || photo.title || 'Selected photo'}
            fill
            sizes={PHOTO_SIZES}
            onLoad={() => {
              loadedCacheRef.current.add(photo.src);
              setLoadedSrc(photo.src);
            }}
            className={`object-contain transition-all duration-200 ease-out ${
              loadedCacheRef.current.has(photo.src) || loadedSrc === photo.src
                ? 'opacity-100 scale-100'
                : 'opacity-0 scale-[0.985]'
            }`}
          />

          {/* Hidden prev/next photos so stepping through the gallery has zero blink */}
          {adjacentIndexes.map((idx) => (
            <Image
              key={idx}
              src={photos[idx].src}
              alt=""
              fill
              sizes={PHOTO_SIZES}
              loading="eager"
              aria-hidden="true"
              onLoad={() => loadedCacheRef.current.add(photos[idx].src)}
              className="hidden"
            />
          ))}

          {/* Top Floating Bar */}
          <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3 sm:p-4 bg-gradient-to-b from-black/60 to-transparent">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-[#120D1D]/80 px-3 py-1 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              <span className="font-mono text-[11px] font-semibold text-amber-300 truncate max-w-[160px] sm:max-w-none">
                {eventName}
              </span>
              <span className="text-white/25 font-mono text-[11px]">·</span>
              <span className="font-mono text-[11px] text-white/80 shrink-0">
                {currentNum} / {totalNum}
              </span>
            </div>

            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close photo preview"
              className="p-2 rounded-full border border-white/15 bg-[#120D1D]/80 text-white/80 hover:border-amber-400/60 hover:text-white backdrop-blur-md transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Floating Prev / Next Controls */}
          {photos.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous photo"
                onClick={() => onChangeIndex((selectedIndex - 1 + photos.length) % photos.length)}
                className="absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full border border-white/15 bg-[#120D1D]/75 text-white/85 hover:border-amber-400/70 hover:bg-[#1F1530] hover:text-white backdrop-blur-md transition-all cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Next photo"
                onClick={() => onChangeIndex((selectedIndex + 1) % photos.length)}
                className="absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full border border-white/15 bg-[#120D1D]/75 text-white/85 hover:border-amber-400/70 hover:bg-[#1F1530] hover:text-white backdrop-blur-md transition-all cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}
        </div>

        {/* Clean Unobstructed Caption Panel Below Photo */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#0C0816] border-t border-white/10">
          <h3 className="text-sm sm:text-lg font-bold text-white leading-snug">
            {shortTitle}
          </h3>
          {photo.desc && (
            <p className="mt-1 text-xs text-[#CFC5DC] line-clamp-2 max-w-2xl">{photo.desc}</p>
          )}
          {photo.location && (
            <p className="mt-1.5 text-[11px] font-mono text-amber-300 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{photo.location}</span>
            </p>
          )}
        </div>

        {/* Mini Filmstrip Inside Viewer for Instant Jumping */}
        {photos.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto px-4 py-3 bg-[#090611] border-t border-white/10">
            {photos.map((p, idx) => {
              const isCurrent = idx === selectedIndex;
              return (
                <button
                  key={`${p.src}-${idx}`}
                  ref={(el) => {
                    thumbRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => onChangeIndex(idx)}
                  aria-label={p.title || `View photo ${idx + 1}`}
                  className={`relative flex-none w-16 aspect-[4/3] rounded-lg overflow-hidden border transition-all cursor-pointer ${
                    isCurrent
                      ? 'border-amber-400 opacity-100 scale-105 shadow-[0_0_12px_rgba(251,191,36,0.3)]'
                      : 'border-white/10 opacity-45 hover:opacity-85'
                  }`}
                >
                  <Image src={p.src} alt="" fill sizes="64px" className="object-cover" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
