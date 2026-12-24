'use client';

import React, { useEffect, useState } from 'react';
import { GalleryPhoto } from './types';
import { GlobeGalleryDesktop } from './GlobeGalleryDesktop';
import { MobileVerticalGallery } from './MobileVerticalGallery';
import { GalleryLightboxPortal } from './GalleryLightboxPortal';

export interface DomeGalleryProps {
  photos: GalleryPhoto[];
}

export const DomeGallery: React.FC<DomeGalleryProps> = ({ photos }) => {
  // Start as null so SSR/first paint never flashes mobile cards on desktop
  const [useDesktopGlobe, setUseDesktopGlobe] = useState<boolean | null>(null);
  const [lightboxPhotos, setLightboxPhotos] = useState<GalleryPhoto[]>(photos);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px) and (pointer: fine)');
    const update = () => setUseDesktopGlobe(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  if (photos.length === 0) return null;

  return (
    <div className="my-6">
      {useDesktopGlobe === null ? (
        <div
          aria-hidden="true"
          className="w-full h-[300px] md:h-[580px] lg:h-[620px] rounded-3xl border border-white/[0.08] bg-[#090611] flex items-center justify-center"
        >
          <div className="h-24 w-24 rounded-full border border-purple-500/25 animate-pulse" />
        </div>
      ) : useDesktopGlobe ? (
        <GlobeGalleryDesktop
          photos={photos}
          isModalOpen={selectedIndex !== null}
          onSelectPhoto={(index) => {
            setLightboxPhotos(photos);
            setSelectedIndex(index);
          }}
        />
      ) : (
        <MobileVerticalGallery
          photos={photos}
          onSelectEventPhotos={(eventPhotos, startIndex) => {
            setLightboxPhotos(eventPhotos);
            setSelectedIndex(startIndex);
          }}
        />
      )}

      <GalleryLightboxPortal
        photos={lightboxPhotos}
        selectedIndex={selectedIndex}
        onClose={() => setSelectedIndex(null)}
        onChangeIndex={setSelectedIndex}
      />
    </div>
  );
};
