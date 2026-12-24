'use client';

import React from 'react';

interface ConstellationCanvasProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export const ConstellationCanvas: React.FC<ConstellationCanvasProps> = ({ canvasRef }) => {
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
};
