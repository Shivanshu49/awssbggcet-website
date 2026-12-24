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
  const [useDesktopGlobe, setUseDesktopGlobe] = useState<boolean>(false);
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
      {useDesktopGlobe ? (
        <GlobeGalleryDesktop
          photos={photos}
          isModalOpen={selectedIndex !== null}
          onSelectPhoto={setSelectedIndex}
        />
      ) : (
        <MobileVerticalGallery photos={photos} onSelectPhoto={setSelectedIndex} />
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
