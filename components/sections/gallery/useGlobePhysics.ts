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
}

interface CardSpring {
  x: number;
  y: number;
  vx: number;
  vy: number;
  scale: number;
  vs: number;
  arrived: boolean;
}

const DRAG_CLICK_THRESHOLD_PX = 6;
const PITCH_LIMIT = 0.95;
const AUTO_SPIN_RAD_PER_SEC = 0.145;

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
}: UseGlobePhysicsOptions) {
  const stateRef = useRef<GlobePhysicsState>({
    rotX: 0.14,
    rotY: 0,
    velX: 0,
    velY: 0,
    targetTiltX: 0,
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

  // Smooth spring-damped cursor parallax offsets (separate from base spin so cursor never fights drag)
  const leanRef = useRef({ x: 0, y: 0 });
  const timeRef = useRef<number>(0);
  // Pre-allocated scratch buffers so rAF produces zero per-frame GC allocations (144Hz+ safe)
  const dotScreenRef = useRef<{ x: number; y: number; depth: number; size: number; alpha: number }[]>([]);
  const springsRef = useRef<CardSpring[]>([]);
  // Deterministic deep-space background stars (normalized 0..1)
  const bgStarsRef = useRef(
    Array.from({ length: 56 }, (_, i) => ({
      nx: ((Math.sin(i * 127.1 + 31.7) * 43758.5453) % 1 + 1) % 1,
      ny: ((Math.sin(i * 269.5 + 183.3) * 43758.5453) % 1 + 1) % 1,
      size: 0.6 + (i % 3) * 0.35,
      phase: i * 0.9,
      amber: i % 9 === 0,
    })),
  );
  const pausedByModalRef = useRef(isPausedByModal);

  useEffect(() => {
    pausedByModalRef.current = isPausedByModal;
  }, [isPausedByModal]);

  const drawFrame = useCallback((dt: number) => {
    const s = stateRef.current;
    const t = timeRef.current;
    const { width, height } = stageSize;
    if (width <= 0 || height <= 0) return;

    const springs = springsRef.current;
    if (springs.length !== nodes.length) {
      springs.length = nodes.length;
      for (let i = 0; i < nodes.length; i++) {
        springs[i] = { x: 0, y: 0, vx: 0, vy: 0, scale: 0, vs: 0, arrived: false };
      }
    }

    const effectiveRotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.rotX + leanRef.current.x));
    const effectiveRotY = s.rotY + leanRef.current.y;

    const tempVec: Vec3 = { x: 0, y: 0, z: 0 };
    const projScratch: ProjectedPoint = { x: 0, y: 0, z: 0, depth: 0, scale: 1 };

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true, desynchronized: true });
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

      // -1. Deep-space twinkling starfield
      const stars = bgStarsRef.current;
      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        const tw = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 1.4 + st.phase));
        ctx.fillStyle = st.amber
          ? `rgba(251, 191, 36, ${(0.35 * tw).toFixed(3)})`
          : `rgba(216, 180, 254, ${(0.32 * tw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(st.nx * width, st.ny * height, st.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 0. Volumetric atmospheric planet halo + Fresnel rim glow
      const haloGrad = ctx.createRadialGradient(
        cx - metrics.radius * 0.25,
        cy - metrics.radius * 0.25,
        metrics.radius * 0.15,
        cx,
        cy,
        metrics.radius * 1.18,
      );
      haloGrad.addColorStop(0, 'rgba(139, 92, 246, 0.19)');
      haloGrad.addColorStop(0.55, 'rgba(110, 68, 255, 0.09)');
      haloGrad.addColorStop(0.88, 'rgba(245, 158, 11, 0.04)');
      haloGrad.addColorStop(1, 'rgba(9, 6, 17, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, metrics.radius * 1.18, 0, Math.PI * 2);
      ctx.fill();

      // Subtle Fresnel sphere rim
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.12)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, metrics.radius * 1.08, 0, Math.PI * 2);
      ctx.stroke();

      // 1. Dual 3D-tilted gyroscope orbital rings + gliding satellite nodes
      const gyroConfigs = [
        { rx: metrics.radius * 1.26, ry: metrics.radius * 0.38, tilt: -0.34, speed: 0.24, color: '167, 139, 250', nodeColor: '251, 191, 36' },
        { rx: metrics.radius * 1.18, ry: metrics.radius * 0.32, tilt: 0.42, speed: -0.18, color: '245, 158, 11', nodeColor: '196, 181, 253' },
      ];
      for (let g = 0; g < gyroConfigs.length; g++) {
        const gc = gyroConfigs[g];
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(gc.tilt);
        ctx.strokeStyle = `rgba(${gc.color}, 0.13)`;
        ctx.lineWidth = 0.9;
        ctx.setLineDash([3, 9]);
        ctx.beginPath();
        ctx.ellipse(0, 0, gc.rx, gc.ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Orbiting luminous satellite pip
        const ang = t * gc.speed + g * 2.1;
        const px = Math.cos(ang) * gc.rx;
        const py = Math.sin(ang) * gc.ry;
        ctx.fillStyle = `rgba(${gc.nodeColor}, 0.22)`;
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${gc.nodeColor}, 0.85)`;
        ctx.beginPath();
        ctx.arc(px, py, 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 2. Project spinning geodesic lattice dots (zero-allocation in-place update)
      const dotScreen = dotScreenRef.current;
      if (dotScreen.length !== lattice.length) {
        dotScreen.length = lattice.length;
        for (let i = 0; i < lattice.length; i++) {
          dotScreen[i] = { x: 0, y: 0, depth: 0, size: 1, alpha: 0.3 };
        }
      }

      for (let i = 0; i < lattice.length; i++) {
        const dot = lattice[i];
        rotateVec3(dot.basePos, effectiveRotX, effectiveRotY, tempVec);
        projectPoint(tempVec, metrics.radius * 1.08, metrics.perspective, projScratch);
        const shimmer = 0.78 + 0.22 * Math.sin(t * 1.5 + i * 0.35);
        const outDot = dotScreen[i];
        outDot.x = cx + projScratch.x;
        outDot.y = cy + projScratch.y;
        outDot.depth = projScratch.depth;
        outDot.size = dot.size * (0.62 + projScratch.depth * 0.55);
        outDot.alpha = dot.alpha * (0.16 + projScratch.depth * 0.84) * shimmer;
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
        rotateVec3(node.basePos, effectiveRotX, effectiveRotY, tempVec);
        projectPoint(tempVec, metrics.radius * 0.96, metrics.perspective, node.projected);
      }

      // 6. Flowing, animated SAME-EVENT constellation threads on hover / event filter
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

            const stagger = Math.min(0.42, g * 0.045);
            const rawProg = Math.max(0, Math.min(1, (s.eventPulse - stagger) / (1 - stagger)));
            const easeProg = 1 - Math.pow(1 - rawProg, 3);
            if (easeProg <= 0.01) continue;

            const midX = (ax + sx) * 0.5;
            const midY = (ay + sy) * 0.5;
            const ctrlX = midX + (midX - cx) * 0.14;
            const ctrlY = midY + (midY - cy) * 0.14;

            // Continuous sub-pixel Bezier curve sampling up to exact `easeProg`
            const steps = 20;
            const grad = ctx.createLinearGradient(ax, ay, sx, sy);
            grad.addColorStop(0, `rgba(251, 191, 36, ${(0.9 * s.eventPulse).toFixed(3)})`);
            grad.addColorStop(0.55, `rgba(245, 158, 11, ${(0.75 * s.eventPulse).toFixed(3)})`);
            grad.addColorStop(1, `rgba(167, 139, 250, ${(0.68 * s.eventPulse).toFixed(3)})`);

            const tracePartialCurve = () => {
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              for (let st = 1; st <= steps; st++) {
                const u = (st / steps) * easeProg;
                const inv = 1 - u;
                const px = inv * inv * ax + 2 * inv * u * ctrlX + u * u * sx;
                const py = inv * inv * ay + 2 * inv * u * ctrlY + u * u * sy;
                ctx.lineTo(px, py);
              }
            };

            // Soft outer glow stroke + crisp gradient core stroke
            tracePartialCurve();
            ctx.strokeStyle = `rgba(245, 158, 11, ${(0.18 * s.eventPulse).toFixed(3)})`;
            ctx.lineWidth = 5.5;
            ctx.stroke();

            tracePartialCurve();
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.65;
            ctx.stroke();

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

            if (easeProg > 0.72) {
              const sp = springs[siblingIdx];
              // Soft, single spring bounce impulse when the thread reaches a sibling card
              if (sp && !sp.arrived) {
                sp.arrived = true;
                const ddx = sx - ax;
                const ddy = sy - ay;
                const len = Math.hypot(ddx, ddy) || 1;
                sp.vx += (ddx / len) * 42;
                sp.vy += (ddy / len) * 42;
                sp.vs += 0.55;
              }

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

    // 7. Integrate per-card soft drift & spring bounce (144Hz+ frame-rate independent)
    const springK = 110;
    const springDamp = 10.5;
    const subDt = Math.min(dt, 0.025);

    for (let i = 0; i < nodes.length; i++) {
      const el = cardRefs.current[i];
      const node = nodes[i];
      const p = node.projected;
      const sp = springs[i];

      if (!el) continue;

      const isHovered = s.hoveredIndex === i;
      const isSibling = s.activeEventKey !== null && node.eventKey === s.activeEventKey;
      const hasFilter = s.activeEventKey !== null;

      if (!isSibling) {
        sp.arrived = false;
      }

      // Delicate zero-gravity drift on linked sibling cards + soft spring return
      const targetDriftX = isSibling && !isHovered ? Math.cos(t * 1.15 + i * 1.7) * 3.4 : 0;
      const targetDriftY = isSibling && !isHovered ? Math.sin(t * 1.35 + i * 1.3) * 4.2 : 0;
      const targetScaleBump = isHovered ? 0.12 : isSibling ? 0.06 : 0;

      sp.vx += ((targetDriftX - sp.x) * springK - sp.vx * springDamp) * subDt;
      sp.vy += ((targetDriftY - sp.y) * springK - sp.vy * springDamp) * subDt;
      sp.vs += ((targetScaleBump - sp.scale) * springK - sp.vs * springDamp) * subDt;
      sp.x += sp.vx * subDt;
      sp.y += sp.vy * subDt;
      sp.scale += sp.vs * subDt;

      let cardScale = 0.58 + p.depth * 0.56 + sp.scale;
      let opacity = 0.2 + p.depth * 0.8;
      let stateAttr: 'idle' | 'hovered' | 'sibling' | 'dimmed' = 'idle';

      if (hasFilter) {
        if (isHovered) {
          opacity = 1;
          stateAttr = 'hovered';
        } else if (isSibling) {
          opacity = Math.max(opacity, 0.94);
          stateAttr = 'sibling';
        } else {
          cardScale *= 0.95;
          opacity *= 0.2;
          stateAttr = 'dimmed';
        }
      }

      const zIndex = isHovered
        ? 100
        : isSibling
        ? Math.round(55 + p.depth * 35)
        : Math.round(1 + p.depth * 49);

      const finalX = p.x + sp.x;
      const finalY = p.y + sp.y;
      el.style.transform = `translate3d(${finalX.toFixed(2)}px, ${finalY.toFixed(2)}px, 0) translate(-50%, -50%) scale(${cardScale.toFixed(3)})`;
      el.style.opacity = opacity.toFixed(3);
      el.style.zIndex = String(zIndex);
      el.style.pointerEvents = p.depth > 0.28 || isSibling ? 'auto' : 'none';
      if (el.dataset.state !== stateAttr) {
        el.dataset.state = stateAttr;
      }
    }
  }, [canvasRef, cardRefs, eventGroups, lattice, metrics, nodes, stageSize]);

  // Delta-time normalized rAF loop (silky across 60Hz, 120Hz, 144Hz displays)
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

      // Smooth spring slowdown when hovering or dragging
      const targetSlow = s.hoveredIndex !== null || s.isDragging || pausedByModalRef.current ? 0.04 : 1.0;
      const slowFactor = 1 - Math.exp(-6.5 * dt);
      s.hoverSlowdown += (targetSlow - s.hoverSlowdown) * slowFactor;

      const targetPulse = s.activeEventKey !== null ? 1.0 : 0.0;
      const pulseRate = targetPulse > s.eventPulse ? 3.8 : 6.0;
      s.eventPulse += (targetPulse - s.eventPulse) * (1 - Math.exp(-pulseRate * dt));

      // Smooth cursor lean interpolation (never spins away, just feels tactile)
      const leanRate = 1 - Math.exp(-4.5 * dt);
      const goalLeanX = s.isCursorInside && !s.isDragging ? s.targetTiltX : 0;
      const goalLeanY = s.isCursorInside && !s.isDragging ? s.targetTiltY : 0;
      leanRef.current.x += (goalLeanX - leanRef.current.x) * leanRate;
      leanRef.current.y += (goalLeanY - leanRef.current.y) * leanRate;

      if (!s.isDragging) {
        if (!reducedMotion && !pausedByModalRef.current) {
          s.rotY += AUTO_SPIN_RAD_PER_SEC * s.hoverSlowdown * dt;
          const breathPitch = 0.14 + Math.sin(timeRef.current * 0.45) * 0.04;
          s.rotX += (breathPitch - s.rotX) * (1 - Math.exp(-1.5 * dt)) * s.hoverSlowdown;
        }

        // Frame-rate independent exponential inertia decay
        const decay = Math.exp(-4.8 * dt);
        s.rotX += s.velX * dt;
        s.rotY += s.velY * dt;
        s.velX *= decay;
        s.velY *= decay;
      }

      s.rotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.rotX));

      drawFrame(dt);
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
      // Gentle tactile lean range (opposite direction to previous, ±0.14 rad max)
      s.targetTiltY = -Math.max(-1, Math.min(1, nx)) * 0.14;
      s.targetTiltX = Math.max(-1, Math.min(1, ny)) * 0.11;

      if (!s.isDragging) return;
      const dx = clientX - s.lastPointerX;
      const dy = clientY - s.lastPointerY;

      s.dragDistance += Math.hypot(dx, dy);
      const dRotY = -dx * 0.0038;
      const dRotX = dy * 0.0032;

      s.rotY += dRotY;
      s.rotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.rotX + dRotX));
      // Convert per-event delta to rad/sec velocity smoothed with previous velocity
      s.velY = s.velY * 0.4 + dRotY * 22;
      s.velX = s.velX * 0.4 + dRotX * 22;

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
    s.targetTiltX = 0;
    s.targetTiltY = 0;
  }, []);

  const setHoveredCard = useCallback(
    (index: number | null) => {
      const s = stateRef.current;
      s.hoveredIndex = index;
      s.activeEventKey = index !== null && nodes[index] ? nodes[index].eventKey : null;
    },
    [nodes],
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
