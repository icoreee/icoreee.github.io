// Document-space dot lattice shared by the cursor and the 404 numerals.
export const dotGrid = {stepX: 7, stepY: 6, radius: 1.35, ink: "#999", peakOpacity: 0.8};

// Centre the alternating rows within one tile, keeping the dot density constant.
export function rowOffset(y, origin = 0) {
  const row = Math.floor((y - origin) / dotGrid.stepY);
  return (row & 1 ? 1 : -1) * dotGrid.stepX / 4;
}

export function firstDot(minimum, step, origin = 0) {
  return origin + Math.floor((minimum - origin) / step) * step + step / 2;
}
