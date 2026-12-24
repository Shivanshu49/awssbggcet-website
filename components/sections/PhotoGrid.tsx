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

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const AUTO_ROTATE_SPEED = 0.22; // radians per second around Y
const INERTIA_DECAY = 0.93;
const DRAG_CLICK_THRESHOLD_PX = 6;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

function buildFibonacciSphere(count: number): { x: number; y: number; z: number }[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 0, y: 0, z: 1 }];
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - ((2 * i + 1) / count); // evenly distributed in (-1, 1)
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i;
    return {
      x: Math.cos(theta) * r,
      y,
      z: Math.sin(theta) * r,
    };
  });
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
  const [isMobile, setIsMobile] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 960, height: 580 });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [frontIdx, setFrontIdx] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [mobileGroup, setMobileGroup] = useState<string>('All');

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 640);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (isMobile) return;
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      setContainerSize({ width: el.clientWidth || 960, height: el.clientHeight || 580 });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isMobile]);

  // ALL images live on one round 3D Fibonacci sphere — no deck splitting.
  const spherePoints = useMemo(() => buildFibonacciSphere(photos.length), [photos.length]);

  // Dynamic globe radius & card sizing so the sphere always feels full and balanced
  const radius = useMemo(() => {
    const maxByWidth = containerSize.width * 0.34;
    const maxByHeight = containerSize.height * 0.38;
    return Math.round(clamp(Math.min(maxByWidth, maxByHeight), 155, 225));
  }, [containerSize.width, containerSize.height]);

  const cardWidth = useMemo(() => {
    const density = Math.sqrt(Math.max(photos.length, 6));
    return Math.round(clamp((radius * 2.55) / density, 82, 148));
  }, [radius, photos.length]);
  const cardHeight = Math.round(cardWidth * 0.75); // uniform 4:3 frame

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

  // Rotation, inertia, and subtle cursor tracking stored in refs (zero re-renders per frame)
  const rotRef = useRef({ x: 0.14, y: 0 });
  const velRef = useRef({ x: 0, y: 0 });
  const cursorTargetRef = useRef({ x: 0, y: 0 }); // normalized -1..1
  const cursorSmoothRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const isInsideRef = useRef(false);
  const isCardHoveredRef = useRef(false);
  const dragDistanceRef = useRef(0);
  const lastPosRef = useRef({ x: 0, y: 0 });
  const lastTimeRef = useRef(0);
  const frontIdxRef = useRef(0);
  const hoveredIdxRef = useRef<number | null>(null);
  const selectedOpenRef = useRef(false);

  useEffect(() => {
    hoveredIdxRef.current = hoveredIdx;
    isCardHoveredRef.current = hoveredIdx !== null;
  }, [hoveredIdx]);

  useEffect(() => {
    selectedOpenRef.current = selectedIndex !== null;
  }, [selectedIndex]);

  const paintGlobe = useCallback(() => {
    const { x: rotX, y: rotY } = rotRef.current;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);

    let bestIdx = 0;
    let bestZ = -2;

    for (let i = 0; i < spherePoints.length; i++) {
      const slot = slotRefs.current[i];
      const pt = spherePoints[i];
      if (!slot || !pt) continue;

      // Rotate around Y then X
      const x1 = pt.x * cosY + pt.z * sinY;
      const z1 = -pt.x * sinY + pt.z * cosY;
      const y2 = pt.y * cosX - z1 * sinX;
      const z2 = pt.y * sinX + z1 * cosX;

      if (z2 > bestZ) {
        bestZ = z2;
        bestIdx = i;
      }

      const focal = radius * 3.2;
      const persp = focal / (focal - z2 * radius);
      const px = x1 * radius * persp;
      const py = y2 * radius * persp;
      const depth = (z2 + 1) / 2; // 0 = back, 1 = front

      // True billboarding + perspective depth scale (zero skew/warping)
      const scale = (0.56 + depth * 0.5) * (0.9 + (persp - 1) * 0.25);
      const opacity = 0.16 + Math.pow(depth, 1.35) * 0.84;

      const isHovered = hoveredIdxRef.current === i;
      slot.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      slot.style.opacity = isHovered ? '1' : opacity.toFixed(3);
      slot.style.zIndex = String(isHovered ? 100 : Math.max(1, Math.min(99, Math.round(depth * 98) + 1)));
      slot.style.pointerEvents = z2 > -0.08 ? 'auto' : 'none';
    }

    if (bestIdx !== frontIdxRef.current) {
      frontIdxRef.current = bestIdx;
      setFrontIdx(bestIdx);
    }
  }, [radius, spherePoints]);

  useLayoutEffect(() => {
    if (isMobile) return;
    paintGlobe();
  }, [isMobile, paintGlobe]);

  useEffect(() => {
    if (isMobile) return;
    const root = rootRef.current;
    if (!root) return;

    const reduceMotion = prefersReducedMotion();
    let raf = 0;
    let prev = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - prev) / 1000, 0.05);
      prev = now;

      // Smoothly damp cursor tracking
      cursorSmoothRef.current.x += (cursorTargetRef.current.x - cursorSmoothRef.current.x) * 0.08;
      cursorSmoothRef.current.y += (cursorTargetRef.current.y - cursorSmoothRef.current.y) * 0.08;

      let changed = false;

      if (isDraggingRef.current) {
        // controlled directly by pointer move handler
      } else if (Math.abs(velRef.current.x) > 0.0005 || Math.abs(velRef.current.y) > 0.0005) {
        rotRef.current.y += velRef.current.y;
        rotRef.current.x = clamp(rotRef.current.x + velRef.current.x, -1.15, 1.15);
        velRef.current.x *= INERTIA_DECAY;
        velRef.current.y *= INERTIA_DECAY;
        changed = true;
      } else if (!reduceMotion && !isCardHoveredRef.current && !selectedOpenRef.current) {
        // Continuous gentle auto-rotation + subtle cursor influence when inside container
        const cursorVelY = isInsideRef.current ? cursorSmoothRef.current.x * 0.55 : 0;
        const cursorVelX = isInsideRef.current ? -cursorSmoothRef.current.y * 0.32 : 0;
        rotRef.current.y += (AUTO_ROTATE_SPEED + cursorVelY) * dt;
        if (isInsideRef.current) {
          rotRef.current.x = clamp(rotRef.current.x + cursorVelX * dt, -1.05, 1.05);
        } else {
          // Gently relax X tilt back toward horizon when cursor leaves
          rotRef.current.x += (0.14 - rotRef.current.x) * dt * 1.2;
        }
        changed = true;
      }

      if (changed) {
        paintGlobe();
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
  }, [isMobile, paintGlobe]);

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
    const dY = dx * 0.0065;
    const dX = -dy * 0.0065;

    rotRef.current.y += dY;
    rotRef.current.x = clamp(rotRef.current.x + dX, -1.15, 1.15);
    velRef.current = {
      y: (dY / dt) * 16,
      x: (dX / dt) * 16,
    };

    lastPosRef.current = { x: clientX, y: clientY };
    lastTimeRef.current = now;
    paintGlobe();
  };

  const handleEnd = () => {
    isDraggingRef.current = false;
  };

  const handleCardClick = (idx: number) => {
    if (dragDistanceRef.current >= DRAG_CLICK_THRESHOLD_PX) return;
    setSelectedIndex(idx);
  };

  const selectedPhoto = selectedIndex !== null ? photos[selectedIndex] : null;

  // Keyboard navigation in inspect modal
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

  const activeIdx = hoveredIdx !== null && hoveredIdx < photos.length ? hoveredIdx : frontIdx;
  const activePhoto = photos[activeIdx];
  const activeNum = String(activeIdx + 1).padStart(2, '0');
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
        /* DESKTOP & TABLET: True 3D Fibonacci Spherical Globe (Billboarded Cards) */
        <div ref={rootRef} className={styles.globeRoot}>
          {/* Top-left hint pill */}
          <div className="absolute top-4 left-4 z-20 pointer-events-none">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#120D1D]/90 border border-white/12 backdrop-blur-md text-[11px] font-mono text-purple-200/90">
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>Drag or move cursor to rotate · Click to inspect</span>
            </div>
          </div>

          {/* Top-right dynamic active caption */}
          {activePhoto && (
            <div className="absolute top-4 right-4 z-20 pointer-events-none max-w-[44%]">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#120D1D]/90 border border-white/12 backdrop-blur-md text-[11px] font-mono text-white/90 truncate">
                <span className="text-amber-300 shrink-0">
                  {activeNum} / {totalNum}
                </span>
                <span className="text-white/30">·</span>
                <span className="truncate">{activePhoto.title || 'Chapter Moment'}</span>
              </div>
            </div>
          )}

          {/* Globe Viewport */}
          <div
            ref={viewportRef}
            className={`${styles.globeViewport} cursor-grab active:cursor-grabbing`}
            onMouseEnter={() => {
              isInsideRef.current = true;
            }}
            onMouseLeave={() => {
              isInsideRef.current = false;
              cursorTargetRef.current = { x: 0, y: 0 };
              setHoveredIdx(null);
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
            {/* Subtle spherical silhouette halo */}
            <div
              className={styles.globeHalo}
              style={{
                width: `${radius * 2.08}px`,
                height: `${radius * 2.08}px`,
              }}
              aria-hidden="true"
            />

            <div className={styles.globeStage}>
              {photos.map((photo, idx) => {
                const isHovered = hoveredIdx === idx;
                const isDimmed = hoveredIdx !== null && !isHovered;

                return (
                  <div
                    key={`${photo.src}-${idx}`}
                    ref={(el) => {
                      slotRefs.current[idx] = el;
                    }}
                    className={styles.globeSlot}
                    style={{
                      width: `${cardWidth}px`,
                      height: `${cardHeight}px`,
                      marginLeft: `${-cardWidth / 2}px`,
                      marginTop: `${-cardHeight / 2}px`,
                    }}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      className={`${styles.globeCard} ${isHovered ? styles.globeCardActive : ''} ${
                        isDimmed ? styles.globeCardDimmed : ''
                      }`}
                      onMouseEnter={() => {
                        hoveredIdxRef.current = idx;
                        setHoveredIdx(idx);
                        paintGlobe();
                      }}
                      onMouseLeave={() => {
                        hoveredIdxRef.current = null;
                        setHoveredIdx(null);
                        paintGlobe();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCardClick(idx);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedIndex(idx);
                        }
                      }}
                    >
                      <Image
                        src={photo.src}
                        alt={photo.alt || photo.title || 'Globe moment'}
                        fill
                        sizes="148px"
                        className={styles.globeCardImage}
                      />
                      <div className={styles.globeCardOverlay}>
                        <p className="font-mono text-[8px] text-amber-300/90 leading-none truncate">
                          {String(idx + 1).padStart(2, '0')} · {extractEventGroup(photo)}
                        </p>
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
