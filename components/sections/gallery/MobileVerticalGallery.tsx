'use client';

import React, { useMemo } from 'react';
import Image from 'next/image';
import { MapPin } from 'lucide-react';
import { GalleryPhoto, resolveEventName, resolveShortTitle } from './types';

interface MobileVerticalGalleryProps {
  photos: GalleryPhoto[];
  onSelectPhoto: (index: number) => void;
}

export const MobileVerticalGallery: React.FC<MobileVerticalGalleryProps> = ({
  photos,
  onSelectPhoto,
}) => {
  const sections = useMemo(() => {
    const groups = new Map<string, { photo: GalleryPhoto; globalIndex: number; shortTitle: string }[]>();
    photos.forEach((photo, globalIndex) => {
      const eventName = resolveEventName(photo);
      const list = groups.get(eventName) ?? [];
      list.push({
        photo,
        globalIndex,
        shortTitle: resolveShortTitle(photo),
      });
      groups.set(eventName, list);
    });
    return Array.from(groups.entries()).map(([eventName, items]) => ({
      eventName,
      items,
    }));
  }, [photos]);

  return (
    <div className="space-y-8">
      {sections.map((section) => (
        <section key={section.eventName} className="space-y-3.5">
          {/* Compact Event Header Pill */}
          <div className="sticky top-20 z-10 flex items-center justify-between">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#120D1D]/90 px-3.5 py-1.5 backdrop-blur-md shadow-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              <span className="font-mono text-[11px] font-semibold text-white">
                {section.eventName}
              </span>
              <span className="font-mono text-[10px] text-[#A89DB5]">
                · {section.items.length} {section.items.length === 1 ? 'photo' : 'photos'}
              </span>
            </div>
          </div>

          {/* Clean Vertical Stack */}
          <div className="flex flex-col gap-4">
            {section.items.map(({ photo, globalIndex, shortTitle }) => (
              <button
                key={`${photo.src}-${globalIndex}`}
                type="button"
                onClick={() => onSelectPhoto(globalIndex)}
                className="group relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#120D1D] text-left transition-colors active:scale-[0.99] hover:border-amber-400/50"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#090611]">
                  <Image
                    src={photo.src}
                    alt={photo.alt || photo.title || shortTitle}
                    fill
                    sizes="(max-width: 768px) 94vw, 600px"
                    loading="lazy"
                    decoding="async"
                    className="object-cover"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#090611]/95 via-[#090611]/55 to-transparent p-3.5 pt-10">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-amber-300">
                        {String(globalIndex + 1).padStart(2, '0')} · {section.eventName}
                      </span>
                      {photo.location && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#CFC5DC] truncate">
                          <MapPin className="h-3 w-3 text-amber-400 shrink-0" />
                          <span className="truncate">{photo.location}</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-semibold text-white leading-snug">
                      {shortTitle}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
