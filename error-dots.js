import {dotGrid, firstDot, rowOffset} from "/dot-grid.js?v=eb20136a3128";

const heading = document.querySelector(".error-page h1");
const picture = heading.querySelector("svg");
const points = picture.querySelector(".digit-points");
const fallback = picture.querySelector(".digit-fallback");
const ctx = document.createElement("canvas").getContext("2d");
const {stepX, stepY, radius, ink, peakOpacity} = dotGrid;

// Use the hover cloud's peak grey as an opaque colour on black. This keeps
// the centres from getting brighter when the two fields coincide.
heading.closest(".error-page").style.setProperty("--error-ink", `color-mix(in srgb, ${ink} ${peakOpacity * 100}%, black)`);
points.style.stroke = "var(--error-ink)";
points.style.strokeWidth = 2 * radius;
const outline = new Path2D(picture.querySelector("defs path").getAttribute("d"));
function draw() {
  const box = picture.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const left = box.left + scrollX, top = box.top + scrollY;
  const matrix = picture.getScreenCTM();
  const originX = matrix.e + scrollX, originY = matrix.f + scrollY;
  const dots = [];
  for (let y = firstDot(top, stepY); y < top + box.height; y += stepY) {
    for (let x = firstDot(left, stepX, rowOffset(y)); x < left + box.width; x += stepX) {
      const px = (x - originX) / matrix.a, py = (y - originY) / matrix.d;
      if (ctx.isPointInPath(outline, px, py)) dots.push("M" + px + " " + py + "h0");
    }
  }
  points.setAttribute("d", dots.join(""));
  fallback.style.display = "none";
}
draw();
const observer = new ResizeObserver(draw);
observer.observe(picture);
observer.observe(document.body);
document.fonts.ready.then(draw);
