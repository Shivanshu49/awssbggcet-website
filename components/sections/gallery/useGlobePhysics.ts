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
  selectedEventKey: string | null;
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
  selectedEventKey,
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

  const timeRef = useRef<number>(0);
  const lastActiveIdxRef = useRef<number>(0);
  const selectedEventRef = useRef<string | null>(selectedEventKey);
  const pausedByModalRef = useRef(isPausedByModal);
  useEffect(() => {
    selectedEventRef.current = selectedEventKey;
    if (stateRef.current.hoveredIndex === null) {
      stateRef.current.activeEventKey = selectedEventKey;
    }
  }, [selectedEventKey]);
  useEffect(() => {
    pausedByModalRef.current = isPausedByModal;
  }, [isPausedByModal]);

  const drawFrame = useCallback(() => {
    const s = stateRef.current;
    const t = timeRef.current;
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

      // 0. Volumetric atmospheric planet halo
      const haloGrad = ctx.createRadialGradient(
        cx - metrics.radius * 0.25,
        cy - metrics.radius * 0.25,
        metrics.radius * 0.15,
        cx,
        cy,
        metrics.radius * 1.15,
      );
      haloGrad.addColorStop(0, 'rgba(139, 92, 246, 0.16)');
      haloGrad.addColorStop(0.6, 'rgba(110, 68, 255, 0.07)');
      haloGrad.addColorStop(1, 'rgba(9, 6, 17, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, metrics.radius * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // 1. Subtle rotating outer orbital ticks & dashed ring
      const outerR = metrics.radius * 1.14;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.06);
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.14)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Two tiny orbiting satellite pips on the outer ring
      for (let p = 0; p < 2; p++) {
        const ang = p * Math.PI + t * 0.22;
        const sx = Math.cos(ang) * outerR;
        const sy = Math.sin(ang) * outerR;
        ctx.fillStyle = p === 0 ? 'rgba(251, 191, 36, 0.75)' : 'rgba(167, 139, 250, 0.7)';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Project spinning geodesic lattice dots
      const dotScreen: { x: number; y: number; depth: number; size: number; alpha: number }[] =
        new Array(lattice.length);

      for (let i = 0; i < lattice.length; i++) {
        const dot = lattice[i];
        rotateVec3(dot.basePos, s.rotX, s.rotY, tempVec);
        projectPoint(tempVec, metrics.radius * 1.08, metrics.perspective, projScratch);
        const shimmer = 0.78 + 0.22 * Math.sin(t * 1.5 + i * 0.35);
        dotScreen[i] = {
          x: cx + projScratch.x,
          y: cy + projScratch.y,
          depth: projScratch.depth,
          size: dot.size * (0.62 + projScratch.depth * 0.55),
          alpha: dot.alpha * (0.16 + projScratch.depth * 0.84) * shimmer,
        };
      }

      // 3. Faint geodesic wireframe lines
      ctx.lineWidth = 0.65;
      for (let i = 0; i < lattice.length; i++) {
        const a = dotScreen[i];
        const neighbors = lattice[i].neighbors;
        for (let k = 0; k < neighbors.length; k++) {
          const b = dotScreen[neighbors[k]];
          const avgDepth = (a.depth + b.depth) * 0.5;
          const lineAlpha = (0.025 + avgDepth * 0.09) * (1 - s.eventPulse * 0.45);
          ctx.strokeStyle = `rgba(139, 92, 246, ${lineAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // 4. Spinning lattice dots
      for (let i = 0; i < dotScreen.length; i++) {
        const d = dotScreen[i];
        const isAmber = i % 17 === 0;
        ctx.fillStyle = isAmber
          ? `rgba(245, 158, 11, ${(d.alpha * 0.85).toFixed(3)})`
          : `rgba(196, 181, 253, ${d.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Project all photo card anchors inside the dotted outer shell
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        rotateVec3(node.basePos, s.rotX, s.rotY, tempVec);
        projectPoint(tempVec, metrics.radius * 0.96, metrics.perspective, node.projected);
      }

      // 6. Flowing, animated SAME-EVENT constellation threads on hover
      if (s.activeEventKey && s.eventPulse > 0.01) {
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

            // Staggered progressive thread extension (0 -> 1)
            const stagger = Math.min(0.42, g * 0.045);
            const rawProg = Math.max(0, Math.min(1, (s.eventPulse - stagger) / (1 - stagger)));
            const easeProg = 1 - Math.pow(1 - rawProg, 3);
            if (easeProg <= 0.01) continue;

            // Curved quadratic control point bowing gently away from globe center
            const midX = (ax + sx) * 0.5;
            const midY = (ay + sy) * 0.5;
            const ctrlX = midX + (midX - cx) * 0.14;
            const ctrlY = midY + (midY - cy) * 0.14;

            // Subdivide curve up to easeProg so the thread visibly flows out from hovered card
            const steps = 16;
            const maxStep = Math.max(1, Math.round(steps * easeProg));

            const grad = ctx.createLinearGradient(ax, ay, sx, sy);
            grad.addColorStop(0, `rgba(251, 191, 36, ${(0.9 * s.eventPulse).toFixed(3)})`);
            grad.addColorStop(0.55, `rgba(245, 158, 11, ${(0.75 * s.eventPulse).toFixed(3)})`);
            grad.addColorStop(1, `rgba(167, 139, 250, ${(0.68 * s.eventPulse).toFixed(3)})`);

            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.75;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            for (let st = 1; st <= maxStep; st++) {
              const u = (st / steps) * easeProg;
              const inv = 1 - u;
              const px = inv * inv * ax + 2 * inv * u * ctrlX + u * u * sx;
              const py = inv * inv * ay + 2 * inv * u * ctrlY + u * u * sy;
              ctx.lineTo(px, py);
            }
            ctx.stroke();

            // Dual flowing energy light packets traveling along the thread
            if (easeProg > 0.35) {
              for (let pkt = 0; pkt < 2; pkt++) {
                const flowU = ((t * 0.52 + g * 0.17 + pkt * 0.5) % 1) * easeProg;
                const invF = 1 - flowU;
                const fx = invF * invF * ax + 2 * invF * flowU * ctrlX + flowU * flowU * sx;
                const fy = invF * invF * ay + 2 * invF * flowU * ctrlY + flowU * flowU * sy;

                ctx.fillStyle = `rgba(253, 230, 138, ${(0.95 * s.eventPulse).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(fx, fy, 2.5, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = `rgba(251, 191, 36, ${(0.28 * s.eventPulse).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(fx, fy, 6.5, 0, Math.PI * 2);
                ctx.fill();
              }
            }

            // Pulsing halo ring at sibling node once thread arrives
            if (easeProg > 0.75) {
              const ringPhase = (t * 0.8 + g * 0.25) % 1;
              const ringR = 4 + ringPhase * 9;
              const ringAlpha = (1 - ringPhase) * 0.55 * s.eventPulse;

              ctx.strokeStyle = `rgba(251, 191, 36, ${ringAlpha.toFixed(3)})`;
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
              ctx.stroke();

              ctx.fillStyle = `rgba(251, 191, 36, ${(0.92 * s.eventPulse).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(sx, sy, 3.1, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }

    // 7. Mutate card DOM transforms directly (zero React re-renders per frame)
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

      let cardScale = 0.58 + p.depth * 0.56;
      let opacity = 0.2 + p.depth * 0.8;
      let stateAttr: 'idle' | 'hovered' | 'sibling' | 'dimmed' = 'idle';

      if (hasFilter) {
        if (isHovered) {
          cardScale *= 1.18;
          opacity = 1;
          stateAttr = 'hovered';
        } else if (isSibling) {
          cardScale *= 1.07;
          opacity = Math.max(opacity, 0.94);
          stateAttr = 'sibling';
        } else {
          cardScale *= 0.95;
          opacity *= 0.2;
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
    let prev = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - prev) / 1000, 0.05);
      prev = now;
      if (!reducedMotion) {
        timeRef.current += dt;
      }

      const s = stateRef.current;

      const targetSlow = s.hoveredIndex !== null || s.isDragging || pausedByModalRef.current ? 0.06 : 1.0;
      s.hoverSlowdown += (targetSlow - s.hoverSlowdown) * 0.08;

      // Smoother, slower build-up on hover so flowing threads are clearly visible
      const targetPulse = s.activeEventKey !== null ? 1.0 : 0.0;
      const pulseSpeed = targetPulse > s.eventPulse ? 0.055 : 0.1;
      s.eventPulse += (targetPulse - s.eventPulse) * pulseSpeed;

      if (!s.isDragging) {
        if (!reducedMotion && !pausedByModalRef.current) {
          const cursorBiasY = s.isCursorInside ? s.targetTiltY * 0.0007 : 0;
          s.rotY += (0.0022 + cursorBiasY) * s.hoverSlowdown;
        }
        s.rotX += s.velX;
        s.rotY += s.velY;
        s.velX *= 0.91;
        s.velY *= 0.91;

        if (!reducedMotion && !pausedByModalRef.current) {
          const breathPitch = 0.14 + Math.sin(timeRef.current * 0.45) * 0.05;
          const pitchTarget = s.isCursorInside ? s.targetTiltX : breathPitch;
          s.rotX += (pitchTarget - s.rotX) * 0.009 * s.hoverSlowdown;
        }
      }

      s.rotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.rotX));

      drawFrame();
      rafId = requestAnimationFrame(tick);
    };

    const unwatch = watchVisibility(root, (visible) => {
      cancelAnimationFrame(rafId);
      prev = performance.now();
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
      s.targetTiltX = Math.max(-0.32, Math.min(0.45, 0.14 - ny * 0.18));

      if (!s.isDragging) return;
      const dx = clientX - s.lastPointerX;
      const dy = clientY - s.lastPointerY;

      s.dragDistance += Math.hypot(dx, dy);
      const dRotY = dx * 0.0032;
      const dRotX = -dy * 0.0028;

      s.rotY += dRotY;
      s.rotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.rotX + dRotX));
      s.velY = dRotY * 0.65;
      s.velX = dRotX * 0.65;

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
    s.activeEventKey = selectedEventRef.current;
    s.targetTiltX = 0.14;
    s.targetTiltY = 0;
  }, []);

  const setHoveredCard = useCallback(
    (index: number | null) => {
      const s = stateRef.current;
      s.hoveredIndex = index;
      s.activeEventKey =
        index !== null && nodes[index] ? nodes[index].eventKey : selectedEventRef.current;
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
