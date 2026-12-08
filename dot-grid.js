// Document-space dot lattice shared by the cursor and the 404 numerals.
export const dotGrid = {step: 8, radius: 1.35, ink: "#999", peakOpacity: 0.8};
export function firstDot(minimum, step, origin = 0) {
  return origin + Math.floor((minimum - origin) / step) * step + step / 2;
}
