'use client';

import React, { useMemo } from 'react';
import Image from 'next/image';
import { Images } from 'lucide-react';
import { GalleryPhoto, resolveEventName, resolveShortTitle } from './types';

interface MobileVerticalGalleryProps {
  photos: GalleryPhoto[];
  onSelectEventPhotos: (eventPhotos: GalleryPhoto[], startIndex: number) => void;
}

export const MobileVerticalGallery: React.FC<MobileVerticalGalleryProps> = ({
  photos,
  onSelectEventPhotos,
}) => {
  const sections = useMemo(() => {
    const groups = new Map<string, GalleryPhoto[]>();
    photos.forEach((photo) => {
      const eventName = resolveEventName(photo);
      const list = groups.get(eventName) ?? [];
      list.push(photo);
      groups.set(eventName, list);
    });
    return Array.from(groups.entries()).map(([eventName, items]) => ({
      eventName,
      items,
      cover: items[0],
    }));
  }, [photos]);

  return (
    <div className="flex flex-col gap-4">
      {sections.map((section) => (
        <button
          key={section.eventName}
          type="button"
          onClick={() => onSelectEventPhotos(section.items, 0)}
          className="group relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#120D1D] text-left transition-colors active:scale-[0.99] hover:border-amber-400/50"
        >
          <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#090611]">
            <Image
              src={section.cover.src}
              alt={section.cover.alt || section.eventName}
              fill
              sizes="(max-width: 768px) 94vw, 600px"
              loading="lazy"
              decoding="async"
              className="object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090611] via-[#090611]/45 to-transparent" />

            <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#120D1D]/85 px-2.5 py-1 font-mono text-[10px] text-amber-300 backdrop-blur-md">
              <Images className="h-3 w-3" />
              <span>{section.items.length} photos</span>
            </div>

            <div className="absolute inset-x-0 bottom-0 p-4">
              <p className="font-mono text-[10px] uppercase tracking-wider text-purple-300">
                Tap to open event gallery
              </p>
              <h4 className="mt-0.5 text-base font-bold text-white">
                {section.eventName}
              </h4>
              <p className="mt-0.5 truncate text-xs text-[#CFC5DC]">
                {resolveShortTitle(section.cover)}
              </p>
            </div>
          </div>
        </button>
      ))}
    </div>
  );
};
