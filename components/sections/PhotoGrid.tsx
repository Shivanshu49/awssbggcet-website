'use client';

import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { Sparkles, X, MapPin, ChevronLeft, ChevronRight } from 'lucide-react';
import { prefersReducedMotion, watchVisibility } from '@/lib/motion';
import styles from './DomeGallery.module.css';

export interface GalleryPhoto {
  src: string;
  alt?: string;
  title?: string;
  desc?: string;
  location?: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
const wrapAngle = (deg: number) => (((deg + 180) % 360) + 360) % 360 - 180;

const SPHERE_BANDS = [
  { lat: -44, cols: 6, offset: 15 },
  { lat: -22, cols: 10, offset: 18 },
  { lat: 0, cols: 12, offset: 0 },
  { lat: 22, cols: 10, offset: 18 },
  { lat: 44, cols: 6, offset: 15 },
] as const;

interface SphereTile {
  lat: number;
  lon: number;
  photo: GalleryPhoto;
  photoIndex: number;
}

function buildCurvedSphereTiles(photos: GalleryPhoto[]): SphereTile[] {
  if (photos.length === 0) return [];
  const tiles: SphereTile[] = [];
  let idx = 0;
  for (const band of SPHERE_BANDS) {
    const step = 360 / band.cols;
    for (let c = 0; c < band.cols; c++) {
      const photoIndex = idx % photos.length;
      tiles.push({
        lat: band.lat,
        lon: wrapAngle(c * step + band.offset),
        photo: photos[photoIndex],
        photoIndex,
      });
      idx++;
    }
  }
  return tiles;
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
  const [viewportWidth, setViewportWidth] = useState(1280);
  const [isMobile, setIsMobile] = useState(false);
  const [hoveredTileIdx, setHoveredTileIdx] = useState<number | null>(null);
  const [frontPhotoIdx, setFrontPhotoIdx] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [mobileGroup, setMobileGroup] = useState<string>('All');

  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      setViewportWidth(w);
      setIsMobile(w < 640);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isTablet = viewportWidth >= 640 && viewportWidth < 1024;
  const radius = isTablet ? 275 : 340;
  const tileWidth = isTablet ? 98 : 122;
  const tileHeight = Math.round(tileWidth * 0.75); // 4:3 frame

  const tiles = useMemo(() => buildCurvedSphereTiles(photos), [photos]);

  // Mobile event groups
  const mobileGroups = useMemo(() => {
    const groups: string[] = [];
    photos.forEach((p) => {
      const g = extractEventGroup(p);
      if (!groups.includes(g)) groups.push(g);
    });
    return groups.length > 1 ? ['All', ...groups] : [];
  }, [photos]);

  const filteredMobilePhotos = useMemo(() => {
    const indexed = photos.map((photo, globalIndex) => ({
      photo,
      globalIndex,
      group: extractEventGroup(photo),
    }));
    if (mobileGroup === 'All' || mobileGroups.length === 0) return indexed;
    return indexed.filter((entry) => entry.group === mobileGroup);
  }, [photos, mobileGroup, mobileGroups.length]);

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const sphereRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef<(HTMLDivElement | null)[]>([]);

  const rotRef = useRef({ x: -6, y: 0 });
  const velRef = useRef({ x: 0, y: 0 });
  const cursorTargetRef = useRef({ x: 0, y: 0 });
  const cursorSmoothRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const isInsideRef = useRef(false);
  const isCardHoveredRef = useRef(false);
  const dragDistanceRef = useRef(0);
  const lastPosRef = useRef({ x: 0, y: 0 });
  const lastTimeRef = useRef(0);
  const hoveredTileRef = useRef<number | null>(null);
  const frontPhotoRef = useRef(0);
  const selectedOpenRef = useRef(false);

  useEffect(() => {
    hoveredTileRef.current = hoveredTileIdx;
    isCardHoveredRef.current = hoveredTileIdx !== null;
  }, [hoveredTileIdx]);

  useEffect(() => {
    selectedOpenRef.current = selectedIndex !== null;
  }, [selectedIndex]);

  const paintSphere = useCallback(() => {
    const sphere = sphereRef.current;
    if (!sphere) return;
    const { x: rotX, y: rotY } = rotRef.current;

    // Push sphere back by radius so the front surface sits cleanly in view
    sphere.style.transform = `translateZ(-${radius * 0.65}px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;

    let bestPhotoIdx = 0;
    let bestFacing = -2;

    const radRotX = (rotX * Math.PI) / 180;
    const cosRX = Math.cos(radRotX);
    const sinRX = Math.sin(radRotX);

    for (let i = 0; i < tiles.length; i++) {
      const tileEl = tileRefs.current[i];
      const t = tiles[i];
      if (!tileEl || !t) continue;

      const relLon = (wrapAngle(t.lon + rotY) * Math.PI) / 180;
      const latRad = (t.lat * Math.PI) / 180;

      // Facing dot product with camera (+Z) after rotateX(rotX) rotateY(rotY)
      const zAfterY = Math.cos(latRad) * Math.cos(relLon);
      const yAfterY = -Math.sin(latRad);
      const facing = zAfterY * cosRX + yAfterY * sinRX; // 1 = front center, -1 = back center

      if (facing > bestFacing) {
        bestFacing = facing;
        bestPhotoIdx = t.photoIndex;
      }

      const isHovered = hoveredTileRef.current === i;
      const isVisible = facing > -0.18;

      if (!isVisible) {
        if (!tileEl.hidden) tileEl.hidden = true;
        continue;
      }
      if (tileEl.hidden) tileEl.hidden = false;

      // Smooth fade on horizon edge so tiles melt cleanly around the globe perimeter
      const horizonFade = clamp((facing + 0.18) / 0.55, 0, 1);
      const opacity = isHovered ? 1 : 0.18 + horizonFade * 0.82;
      tileEl.style.opacity = opacity.toFixed(3);
      tileEl.style.zIndex = String(isHovered ? 100 : Math.max(1, Math.min(99, Math.round(horizonFade * 98) + 1)));
      tileEl.style.pointerEvents = facing > 0.05 ? 'auto' : 'none';
    }

    if (bestPhotoIdx !== frontPhotoRef.current) {
      frontPhotoRef.current = bestPhotoIdx;
      setFrontPhotoIdx(bestPhotoIdx);
    }
  }, [radius, tiles]);

  useLayoutEffect(() => {
    if (isMobile) return;
    paintSphere();
  }, [isMobile, paintSphere]);

  useEffect(() => {
    if (isMobile) return;
    const root = rootRef.current;
    if (!root) return;

    const reduceMotion = prefersReducedMotion();
    let raf = 0;
    let prev = performance.now();
    let elapsed = 0;

    const tick = (now: number) => {
      const dt = Math.min((now - prev) / 1000, 0.05);
      prev = now;
      elapsed += dt;

      cursorSmoothRef.current.x += (cursorTargetRef.current.x - cursorSmoothRef.current.x) * 0.07;
      cursorSmoothRef.current.y += (cursorTargetRef.current.y - cursorSmoothRef.current.y) * 0.07;

      let changed = false;

      if (isDraggingRef.current) {
        // controlled directly by pointer move
      } else if (Math.abs(velRef.current.x) > 0.015 || Math.abs(velRef.current.y) > 0.015) {
        rotRef.current.y = wrapAngle(rotRef.current.y + velRef.current.y);
        rotRef.current.x = clamp(rotRef.current.x + velRef.current.x, -26, 26);
        velRef.current.x *= 0.935;
        velRef.current.y *= 0.935;
        changed = true;
      } else if (!reduceMotion && !isCardHoveredRef.current && !selectedOpenRef.current) {
        const cursorBiasY = isInsideRef.current ? cursorSmoothRef.current.x * 16 : 0;
        const targetX = isInsideRef.current
          ? -cursorSmoothRef.current.y * 12
          : -5 + Math.sin(elapsed * 0.45) * 5;
        rotRef.current.y = wrapAngle(rotRef.current.y + (9.5 + cursorBiasY) * dt);
        rotRef.current.x += (targetX - rotRef.current.x) * Math.min(1, dt * 3.2);
        changed = true;
      }

      if (changed) {
        paintSphere();
      }

      raf = requestAnimationFrame(tick);
    };

    const unwatch = watchVisibility(root, (visible) => {
      cancelAnimationFrame(raf);
      prev = performance.now();
      raf = visible ? requestAnimationFrame(tick) : 0;
    });

    return () => {
      cancelAnimationFrame(raf);
      unwatch();
    };
  }, [isMobile, paintSphere]);

  const handleStart = (clientX: number, clientY: number) => {
    isDraggingRef.current = true;
    velRef.current = { x: 0, y: 0 };
    dragDistanceRef.current = 0;
    lastPosRef.current = { x: clientX, y: clientY };
    lastTimeRef.current = performance.now();
  };

  const handleMove = (clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    if (vp) {
      const rect = vp.getBoundingClientRect();
      cursorTargetRef.current = {
        x: clamp(((clientX - rect.left) / rect.width) * 2 - 1, -1, 1),
        y: clamp(((clientY - rect.top) / rect.height) * 2 - 1, -1, 1),
      };
    }

    if (!isDraggingRef.current) return;
    const dx = clientX - lastPosRef.current.x;
    const dy = clientY - lastPosRef.current.y;
    const now = performance.now();
    const dt = Math.max(now - lastTimeRef.current, 1);

    dragDistanceRef.current += Math.hypot(dx, dy);
    const dY = dx * 0.24;
    const dX = -dy * 0.18;

    rotRef.current.y = wrapAngle(rotRef.current.y + dY);
    rotRef.current.x = clamp(rotRef.current.x + dX, -26, 26);
    velRef.current = {
      y: (dY / dt) * 16,
      x: (dX / dt) * 16,
    };

    lastPosRef.current = { x: clientX, y: clientY };
    lastTimeRef.current = now;
    paintSphere();
  };

  const handleEnd = () => {
    isDraggingRef.current = false;
  };

  const handleTileClick = (photoIndex: number) => {
    if (dragDistanceRef.current >= 6) return;
    setSelectedIndex(photoIndex);
  };

  const selectedPhoto = selectedIndex !== null ? photos[selectedIndex] : null;

  useEffect(() => {
    if (selectedIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedIndex(null);
      if (e.key === 'ArrowRight') setSelectedIndex((prev) => (prev === null ? null : (prev + 1) % photos.length));
      if (e.key === 'ArrowLeft')
        setSelectedIndex((prev) => (prev === null ? null : (prev - 1 + photos.length) % photos.length));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIndex, photos.length]);

  if (photos.length === 0) return null;

  const activePhotoIdx =
    hoveredTileIdx !== null && tiles[hoveredTileIdx] ? tiles[hoveredTileIdx].photoIndex : frontPhotoIdx;
  const activePhoto = photos[activePhotoIdx];
  const activeNum = String(activePhotoIdx + 1).padStart(2, '0');
  const totalNum = String(photos.length).padStart(2, '0');

  return (
    <div className="select-none my-6 relative isolate z-0">
      {isMobile ? (
        /* MOBILE: Clean event-grouped card grid (no globe) */
        <div className="space-y-4">
          {mobileGroups.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {mobileGroups.map((group) => {
                const isActive = mobileGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    onClick={() => setMobileGroup(group)}
                    className={`rounded-full px-3.5 py-1.5 font-mono text-[11px] font-medium transition-all border ${
                      isActive
                        ? 'bg-[#FBBF24]/15 border-[#FBBF24]/70 text-[#FDE68A] shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                        : 'bg-[#120D1D] border-white/10 text-[#A89DB5] hover:border-purple-400/40 hover:text-white'
                    }`}
                  >
                    {group}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            {filteredMobilePhotos.map(({ photo, globalIndex, group }) => (
              <button
                key={`${photo.src}-${globalIndex}`}
                type="button"
                onClick={() => setSelectedIndex(globalIndex)}
                className="group text-left rounded-2xl overflow-hidden bg-[#120D1D] border border-white/10 hover:border-[#FBBF24]/60 transition-all active:scale-[0.98]"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#0a0612]">
                  <Image
                    src={photo.src}
                    alt={photo.alt || photo.title || 'Event photo'}
                    fill
                    sizes="(max-width: 640px) 48vw, 240px"
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <span className="absolute top-2 left-2 rounded-md bg-[#090511]/80 backdrop-blur-sm border border-white/15 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
                    {String(globalIndex + 1).padStart(2, '0')}
                  </span>
                </div>
                <div className="p-2.5 space-y-1">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-purple-300/90 truncate">
                    {group}
                  </p>
                  <p className="text-[11px] font-semibold text-white leading-snug line-clamp-2">
                    {getShortTitle(photo)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* DESKTOP & TABLET: True 3D Curved Spherical Globe */
        <div ref={rootRef} className={styles.globeRoot}>
          {/* Top-left hint pill */}
          <div className="absolute top-4 left-4 z-[130] pointer-events-none">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#120D1D]/90 border border-white/12 backdrop-blur-md text-[11px] font-mono text-purple-200/90">
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>Drag to rotate globe · Click to inspect</span>
            </div>
          </div>

          {/* Top-right dynamic active caption */}
          {activePhoto && (
            <div className="absolute top-4 right-4 z-[130] pointer-events-none max-w-[44%]">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#120D1D]/90 border border-white/12 backdrop-blur-md text-[11px] font-mono text-white/90 truncate">
                <span className="text-amber-300 shrink-0">
                  {activeNum} / {totalNum}
                </span>
                <span className="text-white/30">·</span>
                <span className="truncate">{activePhoto.title || 'Chapter Moment'}</span>
              </div>
            </div>
          )}

          {/* 3D Spherical Stage */}
          <div
            ref={viewportRef}
            className={`${styles.globeViewport} cursor-grab active:cursor-grabbing`}
            onMouseEnter={() => {
              isInsideRef.current = true;
            }}
            onMouseLeave={() => {
              isInsideRef.current = false;
              cursorTargetRef.current = { x: 0, y: 0 };
              setHoveredTileIdx(null);
              handleEnd();
            }}
            onMouseDown={(e) => handleStart(e.clientX, e.clientY)}
            onMouseMove={(e) => handleMove(e.clientX, e.clientY)}
            onMouseUp={handleEnd}
            onTouchStart={(e) => {
              if (e.touches[0]) {
                isInsideRef.current = true;
                handleStart(e.touches[0].clientX, e.touches[0].clientY);
              }
            }}
            onTouchMove={(e) => {
              if (e.touches[0]) handleMove(e.touches[0].clientX, e.touches[0].clientY);
            }}
            onTouchEnd={() => {
              isInsideRef.current = false;
              handleEnd();
            }}
          >
            {/* Atmospheric sphere glow & subtle orbital rings */}
            <div
              className={styles.globeAmbient}
              style={{ width: `${radius * 1.65}px`, height: `${radius * 1.65}px` }}
              aria-hidden="true"
            />
            <div
              className={styles.orbitRingOuter}
              style={{ width: `${radius * 1.95}px`, height: `${radius * 1.95}px` }}
              aria-hidden="true"
            />
            <div
              className={styles.orbitRingInner}
              style={{ width: `${radius * 1.78}px`, height: `${radius * 1.78}px` }}
              aria-hidden="true"
            />

            <div ref={sphereRef} className={styles.sphereStage}>
              {tiles.map((t, idx) => {
                const isHovered = hoveredTileIdx === idx;
                const isDimmed = hoveredTileIdx !== null && !isHovered;

                return (
                  <div
                    key={`${t.photo.src}-${idx}`}
                    ref={(el) => {
                      tileRefs.current[idx] = el;
                    }}
                    className={styles.sphereTile}
                    style={{
                      width: `${tileWidth}px`,
                      height: `${tileHeight}px`,
                      marginLeft: `${-tileWidth / 2}px`,
                      marginTop: `${-tileHeight / 2}px`,
                    }}
                  >
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        transform: `rotateY(${t.lon}deg) rotateX(${t.lat}deg) translateZ(${radius}px)`,
                        transformStyle: 'preserve-3d',
                      }}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        className={`${styles.tileCard} ${isHovered ? styles.tileCardActive : ''} ${
                          isDimmed ? styles.tileCardDimmed : ''
                        }`}
                        onMouseEnter={() => {
                          hoveredTileRef.current = idx;
                          setHoveredTileIdx(idx);
                          paintSphere();
                        }}
                        onMouseLeave={() => {
                          hoveredTileRef.current = null;
                          setHoveredTileIdx(null);
                          paintSphere();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTileClick(t.photoIndex);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedIndex(t.photoIndex);
                          }
                        }}
                      >
                        <Image
                          src={t.photo.src}
                          alt={t.photo.alt || t.photo.title || 'Globe moment'}
                          fill
                          sizes="130px"
                          className={styles.tileImage}
                        />
                        <div className={styles.tileCaption}>
                          <p className="font-mono text-[8px] text-amber-300/95 leading-none truncate">
                            {String(t.photoIndex + 1).padStart(2, '0')} · {extractEventGroup(t.photo)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={styles.vignette} />
          </div>
        </div>
      )}

      {/* Inspect / Lightbox Modal (portaled to document.body to escape 3D stacking contexts) */}
      {selectedPhoto &&
        selectedIndex !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
            onClick={() => setSelectedIndex(null)}
          >
            <div
              className="relative max-w-xl w-full bg-[#120D1D] border border-amber-400/50 rounded-2xl overflow-hidden shadow-[0_0_45px_rgba(255,153,0,0.28)] p-5 sm:p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setSelectedIndex(null)}
                aria-label="Close photo preview"
                className="absolute top-4 right-4 z-10 p-1.5 rounded-lg bg-[#1F1530] text-[#A89DB5] hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-black">
                <Image
                  src={selectedPhoto.src}
                  alt={selectedPhoto.alt || selectedPhoto.title || 'Selected photo'}
                  fill
                  sizes="(max-width: 640px) 100vw, 560px"
                  className="object-contain"
                />
              </div>

              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-[#2A1642] border border-purple-500/40 text-amber-300">
                      {extractEventGroup(selectedPhoto)}
                    </span>
                    <span className="text-[10px] font-mono text-[#A89DB5]">
                      {String(selectedIndex + 1).padStart(2, '0')} / {totalNum}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    {selectedPhoto.title || 'Student Builder Event'}
                  </h3>
                  {selectedPhoto.desc && (
                    <p className="text-xs text-[#A89DB5] leading-relaxed">{selectedPhoto.desc}</p>
                  )}
                  {selectedPhoto.location && (
                    <p className="text-xs font-mono text-amber-300 flex items-center gap-1.5 pt-1">
                      <MapPin className="w-3.5 h-3.5 text-amber-400" />
                      <span>{selectedPhoto.location}</span>
                    </p>
                  )}
                </div>

                {photos.length > 1 && (
                  <div className="flex items-center gap-1.5 shrink-0 pt-1">
                    <button
                      type="button"
                      aria-label="Previous photo"
                      onClick={() =>
                        setSelectedIndex((prev) =>
                          prev === null ? null : (prev - 1 + photos.length) % photos.length,
                        )
                      }
                      className="p-2 rounded-lg bg-[#1F1530] border border-white/10 text-[#CFC5DC] hover:border-amber-400/50 hover:text-white transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      onClick={() =>
                        setSelectedIndex((prev) => (prev === null ? null : (prev + 1) % photos.length))
                      }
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
