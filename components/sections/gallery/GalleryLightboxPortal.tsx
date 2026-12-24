'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { X, MapPin, ChevronLeft, ChevronRight } from 'lucide-react';
import { GalleryPhoto, resolveEventName } from './types';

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

  useEffect(() => {
    setMounted(true);
  }, []);

  const isOpen = mounted && selectedIndex !== null && photos[selectedIndex] !== undefined;

  useEffect(() => {
    if (!isOpen || selectedIndex === null) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onChangeIndex((selectedIndex + 1) % photos.length);
      if (e.key === 'ArrowLeft') onChangeIndex((selectedIndex - 1 + photos.length) % photos.length);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, selectedIndex, photos.length, onClose, onChangeIndex]);

  if (!isOpen || selectedIndex === null) return null;

  const photo = photos[selectedIndex];
  const eventName = resolveEventName(photo);
  const currentNum = String(selectedIndex + 1).padStart(2, '0');
  const totalNum = String(photos.length).padStart(2, '0');

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={photo.title || 'Photo preview'}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="relative max-w-2xl w-full bg-[#120D1D] border border-amber-400/45 rounded-2xl overflow-hidden shadow-[0_0_50px_rgba(255,153,0,0.25)] p-4 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close photo preview"
          className="absolute top-4 right-4 z-10 p-2 rounded-full bg-[#1F1530] border border-white/10 text-[#A89DB5] hover:text-white transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-black">
          <Image
            src={photo.src}
            alt={photo.alt || photo.title || 'Selected photo'}
            fill
            sizes="(max-width: 768px) 100vw, 680px"
            className="object-contain"
          />
        </div>

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-[#2A1642] border border-purple-500/40 text-amber-300">
                {eventName}
              </span>
              <span className="text-[10px] font-mono text-[#A89DB5]">
                {currentNum} / {totalNum}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              {photo.title || 'Student Builder Event'}
            </h3>
            {photo.desc && (
              <p className="text-xs text-[#A89DB5] leading-relaxed">{photo.desc}</p>
            )}
            {photo.location && (
              <p className="text-xs font-mono text-amber-300 flex items-center gap-1.5 pt-1">
                <MapPin className="w-3.5 h-3.5 text-amber-400" />
                <span>{photo.location}</span>
              </p>
            )}
          </div>

          {photos.length > 1 && (
            <div className="flex items-center gap-1.5 shrink-0 pt-1">
              <button
                type="button"
                aria-label="Previous photo"
                onClick={() => onChangeIndex((selectedIndex - 1 + photos.length) % photos.length)}
                className="p-2 rounded-lg bg-[#1F1530] border border-white/10 text-[#CFC5DC] hover:border-amber-400/50 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next photo"
                onClick={() => onChangeIndex((selectedIndex + 1) % photos.length)}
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
  );
};
