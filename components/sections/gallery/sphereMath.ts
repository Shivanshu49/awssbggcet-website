import { Vec3, ProjectedPoint, LatticeDot } from './types';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Generates `count` evenly spaced unit vectors on a sphere (radius = 1).
 */
export function generateFibonacciSphere(count: number): Vec3[] {
  const points: Vec3[] = [];
  if (count <= 0) return points;
  if (count === 1) return [{ x: 0, y: 0, z: 1 }];

  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i;

    points.push({
      x: Math.cos(theta) * ringRadius,
      y,
      z: Math.sin(theta) * ringRadius,
    });
  }
  return points;
}

/**
 * Rotates a 3D unit vector around Y then X axis in-place.
 */
export function rotateVec3(p: Vec3, rotX: number, rotY: number, out: Vec3): Vec3 {
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const x1 = p.x * cosY - p.z * sinY;
  const z1 = p.x * sinY + p.z * cosY;

  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const y2 = p.y * cosX - z1 * sinX;
  const z2 = p.y * sinX + z1 * cosX;

  out.x = x1;
  out.y = y2;
  out.z = z2;
  return out;
}

/**
 * Projects a rotated unit vector onto 2D stage space with perspective.
 */
export function projectPoint(
  rotated: Vec3,
  radius: number,
  perspective: number,
  out: ProjectedPoint,
): ProjectedPoint {
  const wx = rotated.x * radius;
  const wy = rotated.y * radius;
  const wz = rotated.z * radius;

  const scale = perspective / (perspective - wz);
  const depth = (rotated.z + 1) * 0.5;

  out.x = wx * scale;
  out.y = wy * scale;
  out.z = wz;
  out.depth = Math.max(0, Math.min(1, depth));
  out.scale = scale;
  return out;
}

/**
 * Builds a structured latitude/longitude dotted globe shell (concentric polar
 * rings + equatorial parallels) with sparse geodesic wireframe links.
 */
export function buildGeodesicLattice(maxNeighbors = 2): LatticeDot[] {
  const coords: Vec3[] = [];
  const latBands = 19; // denser, crisper concentric parallels

  for (let b = 0; b < latBands; b++) {
    const latDeg = -78 + (b / (latBands - 1)) * 156;
    const latRad = (latDeg * Math.PI) / 180;
    const y = Math.sin(latRad);
    const ringR = Math.cos(latRad);
    const cols = Math.max(10, Math.round(54 * ringR));
    const phase = (b % 2) * (Math.PI / cols);

    for (let c = 0; c < cols; c++) {
      const theta = (c / cols) * Math.PI * 2 + phase;
      coords.push({
        x: Math.cos(theta) * ringR,
        y,
        z: Math.sin(theta) * ringR,
      });
    }
  }

  const maxDistSq = 0.31 * 0.31;

  return coords.map((pos, i) => {
    const candidates: { idx: number; distSq: number }[] = [];

    for (let j = i + 1; j < coords.length; j++) {
      const dx = pos.x - coords[j].x;
      const dy = pos.y - coords[j].y;
      const dz = pos.z - coords[j].z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < maxDistSq) {
        candidates.push({ idx: j, distSq });
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);
    const neighbors = candidates.slice(0, maxNeighbors).map((c) => c.idx);

    return {
      basePos: pos,
      size: 0.95 + (i % 3) * 0.32,
      alpha: 0.25 + (i % 4) * 0.08,
      neighbors,
    };
  });
}

/**
 * Computes responsive sphere radius, card size, and perspective depth.
 * Tuned so the globe fills the stage cleanly and front cards feel close & legible.
 */
export function computeSphereMetrics(width: number, height: number, cardCount: number) {
  const minDim = Math.min(width, height);
  // Sized so outer rings (1.14x) and polar cards fit inside the container with generous margin
  const radius = Math.max(190, Math.min(244, minDim * 0.365));

  const densityFactor = Math.max(0.84, Math.min(1.0, Math.sqrt(20 / Math.max(cardCount, 12))));
  const cardWidth = Math.round(Math.max(106, Math.min(136, radius * 0.52 * densityFactor)));
  const cardHeight = Math.round(cardWidth * 0.72);
  const perspective = radius * 3.1;

  return { radius, cardWidth, cardHeight, perspective };
}
