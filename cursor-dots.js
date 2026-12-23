import {dotGrid, firstDot, rowOffset} from "/dot-grid.js?v=eb20136a3128";

const dots = document.querySelector(".cursor-dots");
const mobileView = matchMedia("(max-width: 650px), (hover: none), (pointer: coarse)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let pointerX = 0;
let pointerY = 0;
let dotsFrame = 0;

const dotCanvas = dots.querySelector("canvas");
const lightSize = 240;
const footerGrid = document.querySelector("#dot-grid");
const {stepX, stepY, radius: dotRadius} = dotGrid;
let gridOriginY = 0;
if (footerGrid) {
  const tileHeight = stepY * 2;
  footerGrid.setAttribute("width", stepX);
  footerGrid.setAttribute("height", tileHeight);
  footerGrid.setAttribute("viewBox", `0 0 ${stepX} ${tileHeight}`);
  const first = footerGrid.querySelector("circle");
  const second = first.cloneNode();
  first.setAttribute("cx", stepX / 2 + rowOffset(0));
  first.setAttribute("cy", stepY / 2);
  second.setAttribute("cx", stepX / 2 + rowOffset(stepY));
  second.setAttribute("cy", stepY * 1.5);
  footerGrid.append(second);
}
const edgeReach = 26;
let outlines = [];
let layoutChanged = true;
const movingPanels = new Set();

// A small Gaussian sprite diffuses each dot beneath the glass, preserving its brightness.
const softDot = document.createElement("canvas");
softDot.width = softDot.height = 36;
const softInk = softDot.getContext("2d");
if (softInk) {
  const falloff = softInk.createRadialGradient(18, 18, 0, 18, 18, 18);
  for (let i = 0; i <= 12; i++) {
    const radius = i / 2;
    const alpha = .228 * Math.exp(-radius * radius / 8);
    falloff.addColorStop(i / 12, `rgba(153, 153, 153, ${alpha})`);
  }
  softInk.fillStyle = falloff;
  softInk.fillRect(0, 0, 36, 36);
}

function measureOutlines() {
  outlines = [];
  // The SVG pattern starts at the footer's bottom edge and repeats in both directions.
  if (footerGrid) gridOriginY = (footerGrid.ownerSVGElement.getBoundingClientRect().bottom + window.scrollY) % footerGrid.height.baseVal.value;
  function add(rect, width, height, radius, angle = 0, panel = null) {
    if (!width || !height) return;
    outlines.push({
      x: rect.left + rect.width / 2 + window.scrollX,
      y: rect.top + rect.height / 2 + window.scrollY,
      halfWidth: width / 2, halfHeight: height / 2, radius, panel,
      cos: Math.cos(angle), sin: Math.sin(angle),
      reachX: rect.width / 2 + edgeReach, reachY: rect.height / 2 + edgeReach
    });
  }

  const panelSelector = ".company, .inline-company, .intro-links a, .social a";
  for (const element of document.querySelectorAll(`.print, .mount, .inline-company img, footer img, .error-page .viewer-website, ${panelSelector}`)) {
    const rect = element.getBoundingClientRect();
    if (element.matches(".print")) {
      const matrix = new DOMMatrix(getComputedStyle(element).transform);
      add(rect, element.offsetWidth, element.offsetHeight, 0, Math.atan2(matrix.b, matrix.a));
    } else if (element.matches(".error-page .viewer-website")) {
      add(rect, rect.width, rect.height, Math.min(rect.width, rect.height) / 2);
    } else if (element.matches(panelSelector)) {
      const radius = parseFloat(getComputedStyle(element).getPropertyValue("--panel-corner"));
      add(rect, rect.width, rect.height, Math.min(radius, rect.height / 2), 0, element);
    } else {
      const radius = element.matches(".mount") ? 16 : Math.min(7, rect.height / 2);
      add(rect, rect.width, rect.height, radius);
    }
  }

  // Follow each rendered line, including short last lines, rather than its full column.
  const range = document.createRange();
  for (const label of document.querySelectorAll("main h1, main h2, .intro-copy p, .intro-links a, .gallery figcaption, footer .social a, footer time, .error-home .name, .error-actions p")) {
    const words = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      if (!words.currentNode.textContent.trim()) continue;
      range.selectNodeContents(words.currentNode);
      for (const line of range.getClientRects()) {
        const height = Math.max(1, line.height - 4);
        add(line, line.width, height, Math.min(5, line.width / 2, height / 2));
      }
    }
  }
  layoutChanged = false;
}

// Draw the silhouettes at their final size, in CSS pixels around the cursor.
const circle = new Path2D();
circle.arc(0, 0, 64, 0, Math.PI * 2);
const square = new Path2D();
square.roundRect(-59, -59, 118, 118, 19);

const flower = new Path2D();
flower.arc(0, 4, 35, 0, Math.PI * 2);
for (let i = 0; i < 5; i++) {
  const angle = i * Math.PI * 2 / 5 - Math.PI / 2;
  const x = 44 * Math.cos(angle), y = 44 * Math.sin(angle) + 4;
  flower.moveTo(x + 25, y);
  flower.arc(x, y, 25, 0, Math.PI * 2);
}

const star = new Path2D(
  "M-4 -61 Q0 -71 4 -61 L22 -24 L65 -17 Q74 -15 67 -9 " +
  "L36 20 L44 60 Q46 67 37 63 L0 43 L-37 63 Q-46 67 -44 60 " +
  "L-36 20 L-67 -9 Q-74 -15 -65 -17 L-22 -24 Z"
);
const heart = new Path2D(
  "M0 63 C-24 42 -66 12 -66 -21 C-66 -59 -22 -73 0 -41 " +
  "C22 -73 66 -59 66 -21 C66 12 24 42 0 63Z"
);
const arm = new Path2D();
arm.roundRect(-74, -19, 148, 38, 19);
const cross = new Path2D();
cross.addPath(arm, new DOMMatrix().rotate(45));
cross.addPath(arm, new DOMMatrix().rotate(-45));
const shapes = [circle, square, flower, star, heart, cross];

// Estimate how much of a grid cell lies inside the outline. Cache the
// six masks so only the first click on each shape needs to sample its edge.
const shapeScale = 0.8;
const masks = new Map();
function shapeMask(shape) {
  if (masks.has(shape)) return masks.get(shape);
  shapeInk.setTransform(shapeScale, 0, 0, shapeScale, 0, 0);
  const values = particles.map(({x, y}) => {
    if (Math.abs(x) > 76 || Math.abs(y) > 76) return 0;
    // All six drawings are symmetric about the vertical axis.
    const u = Math.abs(x);
    let covered = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (shapeInk.isPointInPath(shape, u + dx * stepX / 5, y + dy * stepY / 5)) covered++;
      }
    }
    return Math.max(0, Math.min(1, (covered - 3) / 19));
  });
  masks.set(shape, values);
  return values;
}

// Leave space beyond the idle mask for the initial burst.
const burstSize = 320;
const shapeCanvas = document.createElement("canvas");
shapeCanvas.hidden = true;
dots.append(shapeCanvas);
const shapeInk = shapeCanvas.getContext("2d");
const particles = [];
let previousShape;
let remainingShapes = [];
let held = false;
let clickX, clickY;
let lastFrame = 0;
let buildup = 0;

function assemble(event) {
  if (!remainingShapes.length) remainingShapes = [...shapes];
  const choices = remainingShapes.filter(shape => shape !== previousShape);
  const shape = choices[Math.floor(Math.random() * choices.length)];
  remainingShapes.splice(remainingShapes.indexOf(shape), 1);
  previousShape = shape;
  clickX = event.clientX;
  clickY = event.clientY;
  held = true;
  // Keep the grid centred on a dot so symmetric shapes stay symmetric.
  const rows = Math.ceil(105 / stepY);
  const cols = Math.ceil(105 / stepX);
  if (!particles.length) {
    for (let row = -rows; row <= rows; row++) {
      for (let col = -cols; col <= cols; col++) {
        const y = row * stepY;
        const x = col * stepX + rowOffset(y) - rowOffset(0);
        particles.push({
          x, y,
          dx: 0, dy: 0, vx: 0, vy: 0, alpha: 0
        });
      }
    }
  }
  const mask = shapeMask(shape);
  for (const [index, point] of particles.entries()) {
    point.target = mask[index];
    const angle = Math.atan2(point.y, point.x) + (Math.random() - .5) * 1.65;
    const kick = (520 + Math.random() * 760) * Math.max(.18, 1 - Math.hypot(point.x, point.y) / 134);
    point.vx = kick * Math.cos(angle);
    point.vy = kick * Math.sin(angle);
  }
  lastFrame = performance.now();
}

// Advance the spring in short steps so a slow frame can't fling dots off the canvas.
function advanceShape(now) {
  const elapsed = Math.min(64, Math.max(0, now - lastFrame));
  lastFrame = now;
  const steps = Math.max(1, Math.ceil(elapsed / 8));
  const dt = elapsed / 1000 / steps;
  const mix = 1 - Math.exp(-elapsed / (held ? 95 : 120));
  buildup += (Number(held) - buildup) * mix;
  let moving = false;
  for (const point of particles) {
    point.alpha += ((held ? point.target : 0) - point.alpha) * mix;
    for (let i = 0; i < steps; i++) {
      point.vx -= (150 * point.dx + 15 * point.vx) * dt;
      point.vy -= (150 * point.dy + 15 * point.vy) * dt;
      point.dx += point.vx * dt;
      point.dy += point.vy * dt;
    }
    if (Math.abs(point.dx) + Math.abs(point.dy) > .05 ||
        Math.abs(point.vx) + Math.abs(point.vy) > 1) moving = true;
  }
  if (!held && buildup < .005) {
    resetShape();
    return false;
  }
  if (!held || moving || buildup < .998) return true;
  // Remove the last subpixel spring displacement before the animation sleeps.
  buildup = 1;
  for (const point of particles) {
    point.dx = point.dy = point.vx = point.vy = 0;
    point.alpha = point.target;
  }
  return false;
}

function resetShape() {
  held = false;
  particles.length = 0;
  buildup = 0;
  shapeCanvas.hidden = true;
  dotCanvas.style.removeProperty("opacity");
}

function drawShape(ink, nearby, cx, cy) {
  const scale = dotCanvas.width / lightSize;
  const pixels = Math.round(burstSize * scale);
  if (shapeCanvas.width !== pixels) {
    shapeCanvas.width = shapeCanvas.height = pixels;
    shapeCanvas.style.width = shapeCanvas.style.height = burstSize + "px";
  }
  shapeCanvas.style.left = dotCanvas.style.left;
  shapeCanvas.style.top = dotCanvas.style.top;
  shapeCanvas.hidden = false;
  dotCanvas.style.opacity = 1 - buildup;
  shapeInk.setTransform(scale, 0, 0, scale, pixels / 2, pixels / 2);
  shapeInk.clearRect(-burstSize / 2, -burstSize / 2, burstSize, burstSize);
  shapeInk.fillStyle = dotGrid.ink;
  // Both layers follow the same moving grid. Only the cloud is masked.
  const originY = firstDot(cy, stepY, gridOriginY);
  const originX = firstDot(cx, stepX, rowOffset(originY, gridOriginY));
  for (const point of particles) {
    const x = originX + point.x + point.dx;
    const y = originY + point.y + point.dy;
    if (buildup < .998) drawDot(ink, nearby, x, y, cx, cy);
    if (point.alpha < .005) continue;
    const speed = Math.hypot(point.vx, point.vy);
    const stretch = Math.min(1.9, speed / 180);
    const edgeFade = Math.max(0, Math.min(1, (burstSize / 2 - Math.max(Math.abs(x - cx), Math.abs(y - cy))) / 12));
    shapeInk.globalAlpha = point.alpha * edgeFade;
    drawDot(shapeInk, nearby, x, y, cx, cy, stretch, Math.atan2(point.vy, point.vx));
  }
  shapeInk.globalAlpha = 1;
}

function nearbyOutlines(cx, cy) {
  const reach = particles.length ? burstSize / 2 : lightSize / 2;
  return outlines.filter(o => {
    if (Math.abs(o.x - cx) >= reach + o.reachX ||
        Math.abs(o.y - cy) >= reach + o.reachY) return false;
    if (!o.panel) return true;
    o.reveal = Number(getComputedStyle(o.panel).getPropertyValue("--panel-reveal"));
    return o.reveal > 0;
  });
}

function drawDot(ink, nearby, warpedX, warpedY, cx, cy, stretch = 0, angle = 0) {
  let nearest = edgeReach, nx = 0, ny = 0, softness = 0;
  let panelX = 0, panelY = 0, panelWeight = 0;
  for (const o of nearby) {
    const dx = warpedX - o.x, dy = warpedY - o.y;
    if (Math.abs(dx) > o.reachX || Math.abs(dy) > o.reachY) continue;
    // Distance and outward normal of a rounded rectangle in its local axes.
    const u = dx * o.cos + dy * o.sin, v = dy * o.cos - dx * o.sin;
    const qx = Math.abs(u) - o.halfWidth + o.radius;
    const qy = Math.abs(v) - o.halfHeight + o.radius;
    const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
    // The entire translucent panel has one continuous (quartic) corner.
    const squircle = o.panel && ax > 0 && ay > 0;
    const length = squircle ? (ax ** 4 + ay ** 4) ** .25 : Math.hypot(ax, ay);
    const signed = length + Math.min(Math.max(qx, qy), 0) - o.radius;
    if (o.panel && signed < 0) softness = .28 * o.reveal;
    const distance = o.panel ? Math.abs(signed) : signed;
    if (distance >= (o.panel ? edgeReach : nearest)) continue;
    // Keep the muted grid visible inside the panel, parting it only at its edge.
    const side = o.panel && signed < 0 ? -1 : 1;
    let ux = ax, uy = ay;
    if (squircle) {
      ux = ax ** 3;
      uy = ay ** 3;
    }
    const normalLength = Math.hypot(ux, uy);
    if (normalLength) {
      ux /= normalLength;
      uy /= normalLength;
    } else {
      ux = Number(qx >= qy);
      uy = Number(qy > qx);
    }
    ux *= side * Math.sign(u);
    uy *= side * Math.sign(v);
    if (o.panel) {
      // Crossfade the forces as the pointer passes from one row to the next.
      const strength = o.reveal * (1 - distance / edgeReach) ** 2;
      panelX += ux * strength;
      panelY += uy * strength;
      panelWeight += o.reveal;
    } else {
      nearest = distance;
      nx = ux * o.cos - uy * o.sin;
      ny = ux * o.sin + uy * o.cos;
    }
  }
  if (nearest < -2) return;
  const proximity = Math.max(0, 1 - Math.hypot(warpedX - cx, warpedY - cy) / 112);
  const edgeStrength = (1 - nearest / edgeReach) ** 2;
  const weight = Math.max(1, panelWeight);
  const px = warpedX - cx + 8 * proximity * (nx * edgeStrength + panelX / weight);
  const py = warpedY - cy + 8 * proximity * (ny * edgeStrength + panelY / weight);
  if (softness > 0) {
    const alpha = ink.globalAlpha;
    ink.globalAlpha = alpha * softness;
    ink.drawImage(softDot, px - 6, py - 6, 12, 12);
    ink.globalAlpha = alpha;
  }
  const radius = dotRadius * Math.sqrt(1 - softness);
  if (ink === shapeInk) {
    ink.beginPath();
    ink.ellipse(px, py, radius * (1 + stretch), radius, angle, 0, 2 * Math.PI);
    ink.fill();
  } else {
    ink.moveTo(px + radius, py);
    ink.arc(px, py, radius, 0, 2 * Math.PI);
  }
}

function drawDotField() {
  const ink = dotCanvas.getContext("2d");
  if (!ink) return;
  if (layoutChanged) measureOutlines();
  const scale = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);
  const pixels = Math.round(lightSize * scale);
  if (dotCanvas.width !== pixels || dotCanvas.height !== pixels) {
    dotCanvas.width = dotCanvas.height = pixels;
    dotCanvas.style.width = dotCanvas.style.height = lightSize + "px";
  }
  ink.setTransform(pixels / lightSize, 0, 0, pixels / lightSize, pixels / 2, pixels / 2);
  ink.clearRect(-lightSize / 2, -lightSize / 2, lightSize, lightSize);
  dotCanvas.style.left = pointerX + "px";
  dotCanvas.style.top = pointerY + "px";
  const cx = pointerX + scrollX, cy = pointerY + scrollY;
  const nearby = nearbyOutlines(cx, cy);
  ink.fillStyle = dotGrid.ink;
  ink.beginPath();
  if (particles.length) {
    drawShape(ink, nearby, cx, cy);
    ink.fill();
    return;
  }
  const left = cx - lightSize / 2, top = cy - lightSize / 2;
  for (let y = firstDot(top, stepY, gridOriginY); y < top + lightSize + stepY; y += stepY) {
    for (let x = firstDot(left, stepX, rowOffset(y, gridOriginY)); x < left + lightSize + stepX; x += stepX) {
      drawDot(ink, nearby, x, y, cx, cy);
    }
  }
  ink.fill();
}

function invalidateDotLayout() {
  layoutChanged = true;
  if (dots.classList.contains("visible")) scheduleDots();
}

function syncPanelDots(event) {
  if (event.propertyName !== "--panel-reveal") return;
  if (event.type === "transitionstart") movingPanels.add(event.target);
  else movingPanels.delete(event.target);
  if (dots.classList.contains("visible")) scheduleDots();
}
document.addEventListener("transitionstart", syncPanelDots);
document.addEventListener("transitionend", syncPanelDots);
document.addEventListener("transitioncancel", syncPanelDots);

new ResizeObserver(invalidateDotLayout).observe(document.body);
window.addEventListener("resize", invalidateDotLayout);
document.fonts.ready.then(invalidateDotLayout);

function positionDots(now) {
  dotsFrame = 0;
  const moving = particles.length && advanceShape(now);
  drawDotField();
  if (dots.classList.contains("visible") && (moving || movingPanels.size)) scheduleDots();
}

function scheduleDots() {
  if (!dotsFrame) dotsFrame = requestAnimationFrame(positionDots);
}

function hideDots() {
  resetShape();
  dots.classList.remove("visible");
  cancelAnimationFrame(dotsFrame);
  dotsFrame = 0;
}

function revealDots(event) {
  pointerX = event.clientX;
  pointerY = event.clientY;
  dots.classList.add("visible");
  scheduleDots();
}

window.addEventListener("pointermove", event => {
  if (mobileView.matches || event.pointerType === "touch") return;
  if (held) {
    if (Math.hypot(event.clientX - clickX, event.clientY - clickY) <= 2) return;
    held = false;
    for (const point of particles) {
      point.vx -= point.x * 2.5;
      point.vy -= point.y * 2.5;
    }
    lastFrame = performance.now();
  }
  revealDots(event);
}, { passive: true });
window.addEventListener("pointerdown", event => {
  if (mobileView.matches || event.pointerType === "touch") return;
  if (!event.isPrimary || event.button !== 0 || reducedMotion.matches) return;
  revealDots(event);
  if (shapeInk) assemble(event);
}, { passive: true, capture: true });
mobileView.addEventListener("change", hideDots);
reducedMotion.addEventListener("change", hideDots);
document.documentElement.addEventListener("pointerleave", event => {
  if (event.pointerType !== "touch") hideDots();
});
window.addEventListener("pointercancel", hideDots);
window.addEventListener("blur", hideDots);
window.addEventListener("scroll", () => {
  if (dots.classList.contains("visible")) scheduleDots();
}, { passive: true });
