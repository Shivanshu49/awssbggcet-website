'use client';

import { useEffect, useRef, useCallback } from 'react';
import { prefersReducedMotion, watchVisibility } from '@/lib/motion';
import {
  CardNode,
  GlobePhysicsState,
  LatticeDot,
  ProjectedPoint,
  Vec3,
} from './types';
import { projectPoint, rotateVec3 } from './sphereMath';

interface UseGlobePhysicsOptions {
  rootRef: React.RefObject<HTMLDivElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  cardRefs: React.MutableRefObject<(HTMLDivElement | null)[]>;
  nodes: CardNode[];
  lattice: LatticeDot[];
  eventGroups: Map<string, number[]>;
  stageSize: { width: number; height: number };
  metrics: { radius: number; cardWidth: number; cardHeight: number; perspective: number };
  isPausedByModal: boolean;
  onActiveIndexChange: (index: number) => void;
}

const DRAG_CLICK_THRESHOLD_PX = 6;
const PITCH_LIMIT = 1.05;

export function useGlobePhysics({
  rootRef,
  canvasRef,
  cardRefs,
  nodes,
  lattice,
  eventGroups,
  stageSize,
  metrics,
  isPausedByModal,
  onActiveIndexChange,
}: UseGlobePhysicsOptions) {
  const stateRef = useRef<GlobePhysicsState>({
    rotX: 0.16,
    rotY: 0,
    velX: 0,
    velY: 0,
    targetTiltX: 0.16,
    targetTiltY: 0,
    isDragging: false,
    isCursorInside: false,
    lastPointerX: 0,
    lastPointerY: 0,
    dragDistance: 0,
    hoveredIndex: null,
    activeEventKey: null,
    hoverSlowdown: 1,
    eventPulse: 0,
  });

  const lastActiveIdxRef = useRef<number>(0);
  const pausedByModalRef = useRef(isPausedByModal);
  useEffect(() => {
    pausedByModalRef.current = isPausedByModal;
  }, [isPausedByModal]);

  const drawFrame = useCallback(() => {
    const s = stateRef.current;
    const { width, height } = stageSize;
    if (width <= 0 || height <= 0) return;

    const tempVec: Vec3 = { x: 0, y: 0, z: 0 };
    const projScratch: ProjectedPoint = { x: 0, y: 0, z: 0, depth: 0, scale: 1 };

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;

      // Project spinning geodesic lattice dots
      const dotScreen: { x: number; y: number; depth: number; size: number; alpha: number }[] =
        new Array(lattice.length);

      for (let i = 0; i < lattice.length; i++) {
        const dot = lattice[i];
        rotateVec3(dot.basePos, s.rotX, s.rotY, tempVec);
        projectPoint(tempVec, metrics.radius * 1.09, metrics.perspective, projScratch);
        dotScreen[i] = {
          x: cx + projScratch.x,
          y: cy + projScratch.y,
          depth: projScratch.depth,
          size: dot.size * (0.65 + projScratch.depth * 0.6),
          alpha: dot.alpha * (0.22 + projScratch.depth * 0.78),
        };
      }

      // Faint geodesic wireframe lines
      ctx.lineWidth = 0.8;
      for (let i = 0; i < lattice.length; i++) {
        const a = dotScreen[i];
        const neighbors = lattice[i].neighbors;
        for (let k = 0; k < neighbors.length; k++) {
          const b = dotScreen[neighbors[k]];
          const avgDepth = (a.depth + b.depth) * 0.5;
          const lineAlpha = (0.04 + avgDepth * 0.14) * (1 - s.eventPulse * 0.45);
          ctx.strokeStyle = `rgba(139, 92, 246, ${lineAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // Spinning lattice dots
      for (let i = 0; i < dotScreen.length; i++) {
        const d = dotScreen[i];
        const isAmber = i % 11 === 0;
        ctx.fillStyle = isAmber
          ? `rgba(245, 158, 11, ${(d.alpha * 0.9).toFixed(3)})`
          : `rgba(196, 181, 253, ${d.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Project all photo card anchors
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        rotateVec3(node.basePos, s.rotX, s.rotY, tempVec);
        projectPoint(tempVec, metrics.radius, metrics.perspective, node.projected);
      }

      // Glowing same-event constellation threads on hover
      if (s.activeEventKey && s.eventPulse > 0.02) {
        const group = eventGroups.get(s.activeEventKey) ?? [];
        const anchorIdx = s.hoveredIndex ?? group[0];
        const anchor = nodes[anchorIdx];

        if (anchor && group.length > 1) {
          const ax = cx + anchor.projected.x;
          const ay = cy + anchor.projected.y;

          for (let g = 0; g < group.length; g++) {
            const siblingIdx = group[g];
            if (siblingIdx === anchorIdx) continue;
            const sib = nodes[siblingIdx];
            const sx = cx + sib.projected.x;
            const sy = cy + sib.projected.y;

            const grad = ctx.createLinearGradient(ax, ay, sx, sy);
            grad.addColorStop(0, `rgba(245, 158, 11, ${(0.88 * s.eventPulse).toFixed(3)})`);
            grad.addColorStop(1, `rgba(167, 139, 250, ${(0.62 * s.eventPulse).toFixed(3)})`);

            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(sx, sy);
            ctx.stroke();

            ctx.fillStyle = `rgba(251, 191, 36, ${(0.92 * s.eventPulse).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Mutate card DOM transforms directly (zero React re-renders per frame)
    let frontIdx = 0;
    let bestDepth = -1;

    for (let i = 0; i < nodes.length; i++) {
      const el = cardRefs.current[i];
      const node = nodes[i];
      const p = node.projected;

      if (p.depth > bestDepth) {
        bestDepth = p.depth;
        frontIdx = i;
      }

      if (!el) continue;

      const isHovered = s.hoveredIndex === i;
      const isSibling = s.activeEventKey !== null && node.eventKey === s.activeEventKey;
      const hasFilter = s.activeEventKey !== null;

      let cardScale = 0.62 + p.depth * 0.44;
      let opacity = 0.22 + p.depth * 0.78;
      let stateAttr: 'idle' | 'hovered' | 'sibling' | 'dimmed' = 'idle';

      if (hasFilter) {
        if (isHovered) {
          cardScale *= 1.18;
          opacity = 1;
          stateAttr = 'hovered';
        } else if (isSibling) {
          cardScale *= 1.07;
          opacity = Math.max(opacity, 0.92);
          stateAttr = 'sibling';
        } else {
          cardScale *= 0.96;
          opacity *= 0.22;
          stateAttr = 'dimmed';
        }
      }

      // Bounded z-index [1..100] inside `isolate` container
      const zIndex = isHovered
        ? 100
        : isSibling
        ? Math.round(55 + p.depth * 35)
        : Math.round(1 + p.depth * 49);

      el.style.transform = `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) translate(-50%, -50%) scale(${cardScale.toFixed(3)})`;
      el.style.opacity = opacity.toFixed(3);
      el.style.zIndex = String(zIndex);
      el.style.pointerEvents = p.depth > 0.28 || isSibling ? 'auto' : 'none';
      if (el.dataset.state !== stateAttr) {
        el.dataset.state = stateAttr;
      }
    }

    const discreteActive = s.hoveredIndex !== null ? s.hoveredIndex : frontIdx;
    if (discreteActive !== lastActiveIdxRef.current) {
      lastActiveIdxRef.current = discreteActive;
      onActiveIndexChange(discreteActive);
    }
  }, [canvasRef, cardRefs, eventGroups, lattice, metrics, nodes, onActiveIndexChange, stageSize]);

  // Main rAF loop with visibility watching and reduced-motion support
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const reducedMotion = prefersReducedMotion();
    let rafId = 0;

    const tick = () => {
      const s = stateRef.current;

      const targetSlow = s.hoveredIndex !== null || s.isDragging || pausedByModalRef.current ? 0.08 : 1.0;
      s.hoverSlowdown += (targetSlow - s.hoverSlowdown) * 0.08;

      const targetPulse = s.activeEventKey !== null ? 1.0 : 0.0;
      s.eventPulse += (targetPulse - s.eventPulse) * 0.1;

      if (!s.isDragging) {
        if (!reducedMotion && !pausedByModalRef.current) {
          const cursorBiasY = s.isCursorInside ? s.targetTiltY * 0.0022 : 0;
          s.rotY += (0.0028 + cursorBiasY) * s.hoverSlowdown;
        }
        s.rotX += s.velX;
        s.rotY += s.velY;
        s.velX *= 0.94;
        s.velY *= 0.94;

        if (!reducedMotion && !pausedByModalRef.current) {
          const pitchTarget = s.isCursorInside ? s.targetTiltX : 0.16;
          s.rotX += (pitchTarget - s.rotX) * 0.015 * s.hoverSlowdown;
        }
      }

      s.rotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.rotX));

      drawFrame();
      rafId = requestAnimationFrame(tick);
    };

    const unwatch = watchVisibility(root, (visible) => {
      cancelAnimationFrame(rafId);
      rafId = visible ? requestAnimationFrame(tick) : 0;
    });

    return () => {
      cancelAnimationFrame(rafId);
      unwatch();
    };
  }, [drawFrame, rootRef]);

  const handlePointerDown = useCallback((clientX: number, clientY: number) => {
    const s = stateRef.current;
    s.isDragging = true;
    s.velX = 0;
    s.velY = 0;
    s.dragDistance = 0;
    s.lastPointerX = clientX;
    s.lastPointerY = clientY;
  }, []);

  const handlePointerMove = useCallback(
    (clientX: number, clientY: number, rect: DOMRect) => {
      const s = stateRef.current;
      s.isCursorInside = true;
      const nx = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      const ny = ((clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1;
      s.targetTiltY = Math.max(-1, Math.min(1, nx));
      s.targetTiltX = Math.max(-0.65, Math.min(0.65, -ny * 0.55));

      if (!s.isDragging) return;
      const dx = clientX - s.lastPointerX;
      const dy = clientY - s.lastPointerY;

      s.dragDistance += Math.hypot(dx, dy);
      const dRotY = dx * 0.0052;
      const dRotX = -dy * 0.0046;

      s.rotY += dRotY;
      s.rotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.rotX + dRotX));
      s.velY = dRotY * 0.85;
      s.velX = dRotX * 0.85;

      s.lastPointerX = clientX;
      s.lastPointerY = clientY;
    },
    [],
  );

  const handlePointerUp = useCallback(() => {
    stateRef.current.isDragging = false;
  }, []);

  const handleStageLeave = useCallback(() => {
    const s = stateRef.current;
    s.isCursorInside = false;
    s.isDragging = false;
    s.hoveredIndex = null;
    s.activeEventKey = null;
    s.targetTiltX = 0.16;
    s.targetTiltY = 0;
  }, []);

  const setHoveredCard = useCallback(
    (index: number | null) => {
      const s = stateRef.current;
      s.hoveredIndex = index;
      s.activeEventKey = index !== null && nodes[index] ? nodes[index].eventKey : null;
      if (index !== null) {
        lastActiveIdxRef.current = index;
        onActiveIndexChange(index);
      }
    },
    [nodes, onActiveIndexChange],
  );

  const canClickCard = useCallback(() => {
    return stateRef.current.dragDistance < DRAG_CLICK_THRESHOLD_PX;
  }, []);

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleStageLeave,
    setHoveredCard,
    canClickCard,
  };
}
