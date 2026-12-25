'use client';

import React, { useEffect, useState } from 'react';
import { GalleryPhoto } from './types';
import { GlobeGalleryDesktop } from './GlobeGalleryDesktop';
import { GalleryLightboxPortal } from './GalleryLightboxPortal';

export interface DomeGalleryProps {
  photos: GalleryPhoto[];
}

export const DomeGallery: React.FC<DomeGalleryProps> = ({ photos }) => {
  // Start as null so SSR/first paint never flashes mobile cards on desktop
  const [useDesktopGlobe, setUseDesktopGlobe] = useState<boolean | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px) and (pointer: fine)');
    const update = () => setUseDesktopGlobe(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  // On mobile/touch devices, event photos live inside each Past Event card
  if (photos.length === 0 || useDesktopGlobe === false) return null;

  return (
    <div className="my-6">
      {useDesktopGlobe === null ? (
        <div
          aria-hidden="true"
          className="hidden md:flex w-full h-[620px] lg:h-[680px] rounded-3xl border border-white/[0.08] bg-[#090611] items-center justify-center"
        >
          <div className="h-24 w-24 rounded-full border border-purple-500/25 animate-pulse" />
        </div>
      ) : (
        <GlobeGalleryDesktop
          photos={photos}
          isModalOpen={selectedIndex !== null}
          onSelectPhoto={setSelectedIndex}
        />
      )}

      <GalleryLightboxPortal
        photos={photos}
        selectedIndex={selectedIndex}
        onClose={() => setSelectedIndex(null)}
        onChangeIndex={setSelectedIndex}
      />
    </div>
  );
};
