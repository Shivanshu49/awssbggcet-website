export interface GalleryPhoto {
  src: string;
  alt?: string;
  title?: string;
  desc?: string;
  location?: string;
  event?: string;
  category?: string;
  date?: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
  depth: number;
  scale: number;
}

export interface CardNode {
  index: number;
  photo: GalleryPhoto;
  eventName: string;
  eventKey: string;
  shortTitle: string;
  basePos: Vec3;
  projected: ProjectedPoint;
}

export interface LatticeDot {
  basePos: Vec3;
  size: number;
  alpha: number;
  neighbors: number[];
}

export interface GlobePhysicsState {
  rotX: number;
  rotY: number;
  velX: number;
  velY: number;
  targetTiltX: number;
  targetTiltY: number;
  isDragging: boolean;
  isCursorInside: boolean;
  lastPointerX: number;
  lastPointerY: number;
  dragDistance: number;
  hoveredIndex: number | null;
  activeEventKey: string | null;
  hoverSlowdown: number;
  eventPulse: number;
}

export function resolveEventName(photo: GalleryPhoto): string {
  if (photo.event?.trim()) return photo.event.trim();
  if (photo.category?.trim()) return photo.category.trim();
  const title = (photo.title || '').trim();
  const colonIdx = title.indexOf(':');
  if (colonIdx > 0 && colonIdx <= 24) {
    return title.slice(0, colonIdx).trim();
  }
  if (photo.src.includes('seminar-')) return 'Orientation Seminar';
  return 'Orientation Seminar';
}

export function resolveShortTitle(photo: GalleryPhoto): string {
  const title = (photo.title || 'Chapter Moment').trim();
  const colonIdx = title.indexOf(':');
  if (colonIdx > 0 && colonIdx <= 24) {
    const rest = title.slice(colonIdx + 1).trim();
    if (rest) return rest;
  }
  return title;
}
