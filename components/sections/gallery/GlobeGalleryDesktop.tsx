'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { CardNode, GalleryPhoto, resolveEventName, resolveShortTitle } from './types';
import {
  buildGeodesicLattice,
  computeSphereMetrics,
  generateFibonacciSphere,
} from './sphereMath';
import { ConstellationCanvas } from './ConstellationCanvas';
import { useGlobePhysics } from './useGlobePhysics';

interface GlobeGalleryDesktopProps {
  photos: GalleryPhoto[];
  isModalOpen: boolean;
  onSelectPhoto: (index: number) => void;
}

export const GlobeGalleryDesktop: React.FC<GlobeGalleryDesktopProps> = ({
  photos,
  isModalOpen,
  onSelectPhoto,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const activeCounterRef = useRef<HTMLSpanElement>(null);
  const activeTitleRef = useRef<HTMLSpanElement>(null);

  const [stageSize, setStageSize] = useState({ width: 960, height: 600 });
  const [selectedEventKey, setSelectedEventKey] = useState<string | null>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      setStageSize({
        width: el.clientWidth || 960,
        height: el.clientHeight || 600,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const lattice = useMemo(() => buildGeodesicLattice(2), []);

  const nodes: CardNode[] = useMemo(() => {
    const points = generateFibonacciSphere(photos.length);
    return photos.map((photo, index) => {
      const eventName = resolveEventName(photo);
      return {
        index,
        photo,
        eventName,
        eventKey: eventName.toLowerCase(),
        shortTitle: resolveShortTitle(photo),
        basePos: points[index] ?? { x: 0, y: 0, z: 1 },
        projected: { x: 0, y: 0, z: 0, depth: 0.5, scale: 1 },
      };
    });
  }, [photos]);

  const eventGroups = useMemo(() => {
    const map = new Map<string, number[]>();
    nodes.forEach((node, idx) => {
      const list = map.get(node.eventKey) ?? [];
      list.push(idx);
      map.set(node.eventKey, list);
    });
    return map;
  }, [nodes]);

  const eventFilters = useMemo(() => {
    const seen = new Map<string, { key: string; label: string; count: number }>();
    nodes.forEach((n) => {
      const existing = seen.get(n.eventKey);
      if (existing) {
        existing.count += 1;
      } else {
        seen.set(n.eventKey, { key: n.eventKey, label: n.eventName, count: 1 });
      }
    });
    return seen.size > 1 ? Array.from(seen.values()) : [];
  }, [nodes]);

  const metrics = useMemo(
    () => computeSphereMetrics(stageSize.width, stageSize.height, photos.length),
    [stageSize.width, stageSize.height, photos.length],
  );

  const {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleStageLeave,
    setHoveredCard,
    canClickCard,
  } = useGlobePhysics({
    rootRef,
    canvasRef,
    cardRefs,
    activeCounterRef,
    activeTitleRef,
    nodes,
    lattice,
    eventGroups,
    stageSize,
    metrics,
    selectedEventKey,
    isPausedByModal: isModalOpen,
  });

  const initialNode = nodes[0];
  const totalNum = String(photos.length).padStart(2, '0');

  return (
    <div
      ref={rootRef}
      className="relative isolate z-0 w-full h-[580px] lg:h-[620px] rounded-3xl border border-white/[0.08] ring-1 ring-inset ring-white/[0.05] overflow-hidden select-none contain-[layout_style_paint] cursor-grab active:cursor-grabbing shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
      style={{
        background:
          'radial-gradient(circle at 50% 48%, rgba(110, 68, 255, 0.16) 0%, rgba(14, 10, 25, 0.96) 54%, #080510 100%)',
      }}
      onMouseDown={(e) => handlePointerDown(e.clientX, e.clientY)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        handlePointerMove(e.clientX, e.clientY, rect);
      }}
      onMouseUp={handlePointerUp}
      onMouseLeave={handleStageLeave}
    >
      {/* Top-Left Interactive Event Constellation Filter Pills */}
      {eventFilters.length > 0 && (
        <div
          className="absolute top-4 left-4 z-[120] flex flex-wrap items-center gap-1.5 max-w-[52%]"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setSelectedEventKey(null)}
            className={`rounded-full px-2.5 py-1 font-mono text-[10px] transition-all border backdrop-blur-md cursor-pointer ${
              selectedEventKey === null
                ? 'bg-[#FBBF24]/15 border-[#FBBF24]/70 text-[#FDE68A]'
                : 'bg-[#120D1D]/85 border-white/10 text-[#A89DB5] hover:border-white/25 hover:text-white'
            }`}
          >
            All
          </button>
          {eventFilters.map((ev) => {
            const isActive = selectedEventKey === ev.key;
            return (
              <button
                key={ev.key}
                type="button"
                onClick={() => setSelectedEventKey(isActive ? null : ev.key)}
                className={`rounded-full px-2.5 py-1 font-mono text-[10px] transition-all border backdrop-blur-md cursor-pointer ${
                  isActive
                    ? 'bg-[#FBBF24]/15 border-[#FBBF24]/70 text-[#FDE68A] shadow-[0_0_14px_rgba(251,191,36,0.2)]'
                    : 'bg-[#120D1D]/85 border-white/10 text-[#A89DB5] hover:border-white/25 hover:text-white'
                }`}
              >
                {ev.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Top-Right Live Event & Index Pill (mutated via refs for 0 re-renders) */}
      {initialNode && (
        <div className="pointer-events-none absolute top-4 right-4 z-[120] max-w-[46%]">
          <div className="inline-flex items-center gap-2 truncate rounded-full border border-white/10 bg-[#120D1D]/85 px-3 py-1.5 font-mono text-[11px] text-white/90 backdrop-blur-md">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-65" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
            </span>
            <span ref={activeCounterRef} className="shrink-0 text-amber-300">
              01 / {totalNum}
            </span>
            <span className="text-white/25">·</span>
            <span ref={activeTitleRef} className="truncate">
              {initialNode.eventName} — {initialNode.shortTitle}
            </span>
          </div>
        </div>
      )}

      {/* Outer Encircling Orbital Ring */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          aria-hidden="true"
          className="rounded-full border border-white/10"
          style={{
            width: `${Math.round(metrics.radius * 2.28)}px`,
            height: `${Math.round(metrics.radius * 2.28)}px`,
          }}
        />
      </div>

      {/* GPU HiDPI Canvas: Spinning Geodesic Dots, Wireframe & Hover Constellation Lines */}
      <ConstellationCanvas canvasRef={canvasRef} />

      {/* Center Origin Stage for Projected 3D Photo Cards */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative h-0 w-0">
          {nodes.map((node, idx) => (
            <div
              key={`${node.photo.src}-${idx}`}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              data-state="idle"
              role="button"
              tabIndex={0}
              style={{
                width: `${metrics.cardWidth}px`,
                height: `${metrics.cardHeight}px`,
                willChange: 'transform, opacity',
                backfaceVisibility: 'hidden',
              }}
              className="group absolute top-0 left-0 cursor-pointer overflow-hidden rounded-xl border border-white/15 bg-[#120D1D] shadow-[0_12px_30px_rgba(0,0,0,0.65)] transition-[border-color,box-shadow] duration-200 data-[state=hovered]:border-amber-400/90 data-[state=hovered]:shadow-[0_0_28px_rgba(245,158,11,0.35)] data-[state=sibling]:border-amber-400/60 data-[state=sibling]:shadow-[0_0_20px_rgba(245,158,11,0.2)]"
              onMouseEnter={() => setHoveredCard(idx)}
              onMouseLeave={() => setHoveredCard(null)}
              onClick={(e) => {
                e.stopPropagation();
                if (canClickCard()) onSelectPhoto(idx);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPhoto(idx);
                }
              }}
            >
              <Image
                src={node.photo.src}
                alt={node.photo.alt || node.photo.title || 'Event moment'}
                fill
                sizes="156px"
                className="pointer-events-none object-cover transition-transform duration-300 group-data-[state=hovered]:scale-105"
              />
              {/* Subtle Glass Sheen Highlight */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-black/25 opacity-70" />
              {/* Subtle Corner Target Reticle on Hovered Card */}
              <div className="pointer-events-none absolute inset-1.5 opacity-0 transition-opacity duration-200 group-data-[state=hovered]:opacity-100">
                <span className="absolute top-0 left-0 h-2 w-2 border-t border-l border-amber-300/90" />
                <span className="absolute top-0 right-0 h-2 w-2 border-t border-r border-amber-300/90" />
                <span className="absolute bottom-0 left-0 h-2 w-2 border-b border-l border-amber-300/90" />
                <span className="absolute bottom-0 right-0 h-2 w-2 border-b border-r border-amber-300/90" />
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#090611]/95 via-[#090611]/45 to-transparent px-2 pt-4 pb-1.5">
                <p className="truncate font-mono text-[9px] text-amber-300/95">
                  {String(idx + 1).padStart(2, '0')} · {node.eventName}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Subtle Right-Side Micro-Label */}
      <div className="pointer-events-none absolute top-1/2 right-5 z-[120] -translate-y-1/2 hidden lg:flex items-center gap-1.5">
        <span className="h-1 w-1 rounded-full bg-purple-400/50" />
        <span className="font-mono text-[10px] tracking-[0.2em] text-purple-200/35 uppercase">
          AWS SBG · GCET
        </span>
      </div>

      {/* Subtle Bottom Micro-Label */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-[120] flex justify-center">
        <span className="font-mono text-[10px] tracking-[0.22em] text-purple-200/35 uppercase">
          Chapter Moments
        </span>
      </div>
    </div>
  );
};
