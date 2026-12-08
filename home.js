// Native picture selection skips unsupported codecs. Also fall back if the
// selected file fails to load or decode in either the feed or the dialog.
document.addEventListener("error", event => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.parentElement?.matches("picture")) return;
  const failed = image.currentSrc;
  if (!failed) return;
  for (const source of image.parentElement.querySelectorAll("source[srcset]")) {
    const matches = source.srcset.split(",").some(candidate =>
      new URL(candidate.trim().split(/\s+/)[0], document.baseURI).href === failed);
    if (matches) {
      source.remove();
      break;
    }
  }
}, true);

const dots = document.querySelector(".cursor-dots");
const mobileView = matchMedia("(max-width: 650px), (hover: none), (pointer: coarse)");
let reviewImages;
let reviewReady = Promise.resolve();
if (new URLSearchParams(location.search).has("review")) {
  const fragment = location.hash.slice(1);
  // The private review URL keeps its access key in the fragment.
  document.querySelector(".footer-mark").addEventListener("click", event => {
    event.preventDefault();
    document.body.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
  reviewReady = import("./hops-review.js?v=825807a0de18").then(async module => {
    reviewImages = await module.unlockHops(fragment);
  }).catch(() => {});
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let pointerX = 0;
let pointerY = 0;
let dotsFrame = 0;

const dotCanvas = dots.querySelector("canvas");
const waveLayer = document.querySelector(".click-waves");
const lightSize = 240;
const footerGrid = document.querySelector("#dot-grid");
const gridStep = footerGrid.width.baseVal.value;
const dotRadius = footerGrid.querySelector("circle").r.baseVal.value;
const footerCanvas = document.querySelector(".footer-dots canvas");
let gridOriginY = 0;
const edgeReach = 26;
let outlines = [];
let layoutChanged = true;
const clickWaves = [];
const waveRadius = 105;
const waveSpeed = 0.22; // CSS pixels per millisecond
const crestDuration = 110;
const springDuration = 700;
const waveLifetime = waveRadius / waveSpeed + springDuration;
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
  gridOriginY = (footerGrid.ownerSVGElement.getBoundingClientRect().bottom + window.scrollY) % gridStep;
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
  for (const element of document.querySelectorAll(`.print, .mount, .inline-company img, footer img, ${panelSelector}`)) {
    const rect = element.getBoundingClientRect();
    if (element.matches(".print")) {
      const matrix = new DOMMatrix(getComputedStyle(element).transform);
      add(rect, element.offsetWidth, element.offsetHeight, 0, Math.atan2(matrix.b, matrix.a));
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
  for (const label of document.querySelectorAll("main h1, main h2, .intro-copy p, .intro-links a, .gallery figcaption, footer .social a, footer time")) {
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

// A radial impulse reaches each grid point in turn. Its damped spring
// crosses the resting position on the way back; successive clicks add up.
function moveDot(point, x, y, now) {
  point.x = x;
  point.y = y;
  for (const wave of clickWaves) {
    const dx = x - wave.x, dy = y - wave.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (!distance || distance >= waveRadius) continue;
    const age = now - wave.start - distance / waveSpeed;
    if (age <= 0 || age >= springDuration) continue;
    const spring = Math.sin(age / 44) * Math.exp(-age / 135);
    const shift = 22 * spring * (1 - distance / waveRadius) ** 2 / distance;
    point.x += dx * shift;
    point.y += dy * shift;
  }
}

function drawFooterWave(now) {
  if (!clickWaves.length) {
    footerCanvas.hidden = true;
    return;
  }
  const bounds = footerGrid.ownerSVGElement.getBoundingClientRect();
  const top = bounds.top + window.scrollY, left = bounds.left + window.scrollX;
  if (bounds.top >= innerHeight || bounds.bottom <= 0 ||
      !clickWaves.some(wave => wave.y + waveRadius >= top && wave.y - waveRadius <= top + bounds.height)) {
    footerCanvas.hidden = true;
    return;
  }
  const ctx = footerCanvas.getContext("2d");
  if (!ctx) return;
  const scale = Math.min(window.devicePixelRatio || 1, 3);
  const width = Math.round(bounds.width * scale), height = Math.round(bounds.height * scale);
  if (footerCanvas.width !== width) footerCanvas.width = width;
  if (footerCanvas.height !== height) footerCanvas.height = height;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, bounds.width, bounds.height);
  ctx.fillStyle = "white";
  ctx.beginPath();
  const point = { x: 0, y: 0 };
  for (let y = bounds.height % gridStep - gridStep / 2; y < bounds.height; y += gridStep) {
    for (let x = gridStep / 2; x < bounds.width; x += gridStep) {
      moveDot(point, left + x, top + y, now);
      ctx.moveTo(point.x - left + dotRadius, point.y - top);
      ctx.arc(point.x - left, point.y - top, dotRadius, 0, 2 * Math.PI);
    }
  }
  ctx.fill();
  footerCanvas.hidden = false;
}

function drawDotField(now, wave) {
  const fieldSize = wave ? 2 * (waveRadius + gridStep) : lightSize;
  const canvas = wave ? wave.canvas : dotCanvas;
  const ink = canvas.getContext("2d");
  if (!ink) return;
  if (layoutChanged) measureOutlines();
  const scale = Math.min(window.devicePixelRatio || 1, 3);
  const pixels = Math.round(fieldSize * scale);
  if (canvas.width !== pixels || canvas.height !== pixels) {
    canvas.width = canvas.height = pixels;
    canvas.style.width = canvas.style.height = fieldSize + "px";
  }
  ink.setTransform(pixels / fieldSize, 0, 0, pixels / fieldSize, 0, 0);
  ink.clearRect(0, 0, fieldSize, fieldSize);
  const headX = pointerX + window.scrollX, headY = pointerY + window.scrollY;
  const cx = wave ? wave.x : headX;
  const cy = wave ? wave.y : headY;
  canvas.style.left = (cx - window.scrollX) + "px";
  canvas.style.top = (cy - window.scrollY) + "px";
  const left = cx - fieldSize / 2;
  const top = cy - fieldSize / 2;
  const nearby = outlines.filter(o => {
    if (Math.abs(o.x - cx) >= fieldSize / 2 + o.reachX ||
        Math.abs(o.y - cy) >= fieldSize / 2 + o.reachY) return false;
    if (!o.panel) return true;
    o.reveal = Number(getComputedStyle(o.panel).getPropertyValue("--panel-reveal"));
    return o.reveal > 0;
  });

  ink.fillStyle = wave ? "#fff" : "#999";
  ink.beginPath();
  const point = { x: 0, y: 0 };
  const firstRow = gridOriginY + Math.floor((top - gridOriginY) / gridStep) * gridStep + gridStep / 2;
  for (let y = firstRow; y < top + fieldSize + gridStep; y += gridStep) {
    for (let x = Math.floor(left / gridStep) * gridStep + gridStep / 2; x < left + fieldSize + gridStep; x += gridStep) {
      let light = 1;
      if (wave) {
        const distance = Math.hypot(x - cx, y - cy);
        const age = now - wave.start - distance / waveSpeed;
        if (age <= 0 || age >= crestDuration || distance >= waveRadius) continue;
        light = Math.sin(Math.PI * age / crestDuration) ** 2 * Math.min(1, (waveRadius - distance) / 32);
      }
      moveDot(point, x, y, now);
      const warpedX = point.x, warpedY = point.y;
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
      if (nearest < -2) continue;
      const proximity = Math.max(0, 1 - Math.hypot(x - headX, y - headY) / 112);
      const edgeStrength = (1 - nearest / edgeReach) ** 2;
      const weight = Math.max(1, panelWeight);
      const px = warpedX - left + 8 * proximity * (nx * edgeStrength + panelX / weight);
      const py = warpedY - top + 8 * proximity * (ny * edgeStrength + panelY / weight);
      if (softness > 0 && !wave) {
        ink.globalAlpha = softness;
        ink.drawImage(softDot, px - 6, py - 6, 12, 12);
        ink.globalAlpha = 1;
      }
      const sharpRadius = dotRadius * Math.sqrt(1 - softness) * (wave ? 1 + .35 * light : 1);
      if (sharpRadius > 0) {
        if (wave) {
          ink.globalAlpha = light * (1 - softness);
          ink.beginPath();
        }
        ink.moveTo(px + sharpRadius, py);
        ink.arc(px, py, sharpRadius, 0, 2 * Math.PI);
        if (wave) ink.fill();
      }
    }
  }
  if (!wave) ink.fill();
  ink.globalAlpha = 1;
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
  while (clickWaves.length && now - clickWaves[0].start >= waveLifetime) clickWaves.shift().canvas.remove();
  drawDotField(now);
  drawFooterWave(now);
  for (const wave of clickWaves) {
    if (now - wave.start <= waveRadius / waveSpeed + crestDuration) drawDotField(now, wave);
    else wave.canvas.hidden = true;
  }
  if (dots.classList.contains("visible") && (clickWaves.length || movingPanels.size)) scheduleDots();
}

function scheduleDots() {
  if (!dotsFrame) dotsFrame = requestAnimationFrame(positionDots);
}

function hideDots() {
  for (const wave of clickWaves) wave.canvas.remove();
  clickWaves.length = 0;
  footerCanvas.hidden = true;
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
  if (!mobileView.matches && event.pointerType !== "touch") revealDots(event);
}, { passive: true });
window.addEventListener("pointerdown", event => {
  if (mobileView.matches || event.pointerType === "touch") return;
  if (!event.isPrimary || event.button !== 0 || reducedMotion.matches) return;
  revealDots(event);
  if (clickWaves.length >= 4) clickWaves.shift().canvas.remove();
  const canvas = document.createElement("canvas");
  waveLayer.append(canvas);
  clickWaves.push({ x: event.pageX, y: event.pageY, start: performance.now(), canvas });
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

const portrait = document.querySelector(".print");
const reverse = portrait.querySelector(".print-back");
portrait.disabled = false;

portrait.addEventListener("click", () => {
  const flipped = portrait.getAttribute("aria-pressed") !== "true";
  portrait.setAttribute("aria-pressed", String(flipped));
  reverse.setAttribute("aria-hidden", String(!flipped));
  portrait.setAttribute("aria-label", flipped
    ? `${reverse.querySelector("span").textContent} Flip back to the portrait.`
    : "Flip portrait of Dmitry Frolov");
});

portrait.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch") return;
  const bounds = portrait.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width;
  const y = (event.clientY - bounds.top) / bounds.height;
  portrait.style.setProperty("--tilt-x", (0.5 - y) * 24 + "deg");
  portrait.style.setProperty("--tilt-y", (x - 0.5) * 28 + "deg");
  portrait.style.setProperty("--press-x", x * 100 + "%");
  portrait.style.setProperty("--press-y", y * 100 + "%");
  portrait.style.setProperty("--sheen-position", (75 - x * 50) + "%");
});
portrait.addEventListener("pointerleave", () => {
  portrait.style.removeProperty("--tilt-x");
  portrait.style.removeProperty("--tilt-y");
});

const viewer = document.querySelector(".viewer");
if (typeof viewer.showModal === "function") {
  const gallery = document.querySelector(".gallery");
  const title = viewer.querySelector("#viewer-title");
  const stream = viewer.querySelector(".viewer-stream");

  const header = viewer.querySelector(".viewer-header");
  const scroller = viewer.querySelector(".viewer-scroll");
  viewer.addEventListener("keydown", () => scroller.removeAttribute("data-pointer-open"));
  const closeButton = viewer.querySelector(".viewer-close");
  function syncHeaderShade() {
    const opacity = Math.min(1, Math.max(0, scroller.scrollTop / 32));
    header.style.setProperty("--header-shade", opacity);
  }
  scroller.addEventListener("scroll", syncHeaderShade, { passive: true });

  // Use the homepage captions as the single source for project names and descriptions.
  const projects = new Map();
  for (const card of gallery.querySelectorAll("figure")) {
    const project = card.querySelector("figcaption strong").textContent.trim();
    if (!projects.has(project)) projects.set(project, []);
    projects.get(project).push(card);
  }

  // Every image in this project shares a width that fits its tallest frame
  // and stays within the native resolution of its smallest source.
  function syncProjectSize() {
    const figures = Array.from(stream.children);
    for (const property of ["source-width", "image-ratio"]) {
      const minimum = Math.min(...figures.map(figure =>
        parseFloat(figure.style.getPropertyValue("--" + property))));
      viewer.style.setProperty("--project-" + property, property === "source-width" ? minimum + "px" : minimum);
    }
  }

  function projectFigure(card) {
    const figure = document.createElement("figure");
    const link = card.querySelector(".mount");
    const picture = document.createElement("picture");
    picture.className = "viewer-picture";
    for (const source of link.querySelectorAll("source")) picture.append(source.cloneNode(false));
    const image = link.querySelector("img").cloneNode(false);
    picture.append(image);
    const width = Number(image.getAttribute("width"));
    const height = Number(image.getAttribute("height"));
    figure.style.setProperty("--source-width", width + "px");
    figure.style.setProperty("--image-ratio", width / height);
    if (image.hasAttribute("data-review-image")) reviewImages.observe(image, true);

    const caption = document.createElement("figcaption");
    caption.textContent = card.querySelector("figcaption span").textContent;
    figure.append(picture, caption);
    return figure;
  }

  function setPixelRatio() {
    viewer.style.setProperty("--pixel-ratio", Math.max(1, window.devicePixelRatio || 1));
  }
  window.addEventListener("resize", () => {
    if (viewer.open) setPixelRatio();
  });

  const experience = document.querySelector(".experience");
  const companyLinks = new Map(Array.from(experience.querySelectorAll(".company[data-project]"),
    link => [link.dataset.project, link]));
  const projectInfo = header.querySelector(".viewer-identity");
  const projectColumn = header.querySelector(".viewer-project");
  let openingCard;
  let frameTransition;
  const description = header.querySelector("#viewer-description");
  const website = header.querySelector(".viewer-website");

  const websiteLabel = website.querySelector("span");
  // The sticky link stays under a stationary mouse even when scrolling
  // temporarily suspends the browser's native :hover state.
  scroller.addEventListener("pointermove", event => {
    website.classList.toggle("is-hovered", event.pointerType !== "touch" && website.contains(event.target));
  }, { passive: true });
  const clearWebsiteHover = () => website.classList.remove("is-hovered");
  scroller.addEventListener("pointerleave", clearWebsiteHover);
  viewer.addEventListener("close", clearWebsiteHover);
  window.addEventListener("blur", clearWebsiteHover);

  stream.addEventListener("click", event => {
    const link = event.target.closest('.case-story a[href^="#"]');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = stream.querySelector(link.hash);
    if (!target) return;
    event.preventDefault();
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  });

  function openProject(project, cards, selectedCard) {
    const first = cards?.[0];
    const company = companyLinks.get(project);
    projectInfo.querySelector("img")?.remove();
    if (company) {
      const logo = company.querySelector("img").cloneNode();
      projectInfo.prepend(logo);
      header.style.setProperty("--project-icon-height", logo.height + "px");
    } else {
      header.style.removeProperty("--project-icon-height");
    }
    title.textContent = project;
    description.textContent = company ? company.querySelector("p").textContent : first.dataset.description;
    const isCase = company?.hasAttribute("data-case-study") ?? false;
    viewer.toggleAttribute("data-case", isCase);
    const details = isCase ? company.dataset : first.dataset;
    website.href = details.website;
    websiteLabel.textContent = details.linkLabel || website.hostname.replace(/^www\./, "");
    website.setAttribute("aria-label", project + " — " + websiteLabel.textContent);
    if (isCase) {
      stream.replaceChildren(document.getElementById("appulate-case").content.cloneNode(true));
    } else {
      const orderedCards = selectedCard ? [selectedCard, ...cards.filter(card => card !== selectedCard)] : cards;
      stream.replaceChildren(...orderedCards.map(projectFigure));
      syncProjectSize();
    }
    setPixelRatio();
    scroller.autofocus = mobileView.matches;
    closeButton.autofocus = !mobileView.matches;
    viewer.showModal();
    measureHeader();
    fitPublicImages();
    scroller.scrollTop = 0;
    syncHeaderShade();
    // Establish the transparent top-layer state before starting the entrance.
    viewer.getBoundingClientRect();
    viewer.classList.add("is-visible");
  }

  function measureHeader() {
    if (viewer.open) viewer.style.setProperty("--header-height", header.offsetHeight + "px");
  }
  new ResizeObserver(measureHeader).observe(header);
  function fitPublicImages() {
    if (!viewer.open) return;
    const sizes = Math.ceil(projectColumn.getBoundingClientRect().width) + "px";
    for (const source of stream.querySelectorAll("source[srcset]")) source.sizes = sizes;
  }
  new ResizeObserver(fitPublicImages).observe(projectColumn);

  function canMoveFrame(frame) {
    if (!frame || !document.startViewTransition || reducedMotion.matches || window.visualViewport?.scale > 1) return false;
    const bounds = frame.getBoundingClientRect();
    return bounds.bottom > 0 && bounds.top < window.innerHeight;
  }

  function moveFrame(from, update) {
    // Capture the image itself. The moving frame supplies the corner once,
    // instead of crossfading two baked-in corners at different scales.
    const source = from.querySelector("img");
    let to;
    document.documentElement.classList.add("moving-project-frame");
    source.style.viewTransitionName = "project-frame";
    frameTransition = document.startViewTransition(() => {
      source.style.removeProperty("view-transition-name");
      to = update().querySelector("img");
      to.style.viewTransitionName = "project-frame";
    });
    frameTransition.finished.finally(() => {
      source.style.removeProperty("view-transition-name");
      to?.style.removeProperty("view-transition-name");
      document.documentElement.classList.remove("moving-project-frame");
      frameTransition = null;
    });
  }

  // The full portfolio uses a same-origin shell. Keep navigation in the
  // address bar while leaving the encrypted gallery's iframe URL intact.
  let routeWindow = window;
  if (window.parent !== window) {
    try {
      if (/^\/full\/?$/.test(parent.location.pathname)) routeWindow = parent;
    } catch { /* An unrelated embed owns its own history. */ }
  }
  const inLegacyReview = routeWindow === window && new URLSearchParams(location.search).has("review");
  const session = crypto.randomUUID();
  const projectNames = new Map([...projects.keys(), ...companyLinks.keys()].map(name =>
    [name.toLowerCase().replaceAll(" ", "-"), name]));
  const slugOf = project => project.toLowerCase().replaceAll(" ", "-");
  function routeURL(project) {
    const url = new URL(routeWindow.location.href);
    const slug = project ? slugOf(project) : "";
    if (inLegacyReview) {
      if (slug) url.searchParams.set("project", slug);
      else url.searchParams.delete("project");
    } else {
      url.hash = slug;
    }
    return url;
  }
  function currentProject() {
    const url = new URL(routeWindow.location.href);
    return projectNames.get(inLegacyReview ? url.searchParams.get("project") : url.hash.slice(1));
  }
  function cardsFor(project) {
    return Array.from(gallery.querySelectorAll("figure")).filter(card =>
      card.querySelector("figcaption strong").textContent.trim() === project);
  }
  function isAvailable(project) {
    return companyLinks.get(project)?.hasAttribute("data-case-study") ||
      !!cardsFor(project)[0]?.querySelector("a.mount");
  }
  function wireProjectLinks() {
    for (const project of projectNames.values()) {
      if (!isAvailable(project)) continue;
      const links = cardsFor(project).map(card => card.querySelector("a.mount"));
      if (companyLinks.has(project)) links.push(companyLinks.get(project));
      for (const link of links) {
        link.href = routeURL(project).href;
        link.setAttribute("aria-haspopup", "dialog");
      }
    }
  }
  let activeProject;
  let routeChange = 0;
  let closing;
  let returning = false;
  async function syncRoute(selectedCard = null, pointer = false) {
    const change = ++routeChange;
    if (frameTransition) await frameTransition.finished.catch(() => {});
    if (closing) await closing;
    if (change !== routeChange) return;
    const project = currentProject();
    if (viewer.open && activeProject === project) return;
    if (viewer.open) {
      closing = closeProject();
      await closing;
      closing = null;
      if (change !== routeChange) return;
    }
    activeProject = project;
    if (!project) {
      const y = routeWindow.history.state?.portfolioScroll;
      if (Number.isFinite(y)) window.scrollTo(0, y);
      return;
    }
    const cards = cardsFor(project);
    if (!isAvailable(project)) {
      cards[0]?.scrollIntoView({ block: "start" });
      return;
    }
    scroller.toggleAttribute("data-pointer-open", mobileView.matches && pointer);
    openingCard = selectedCard?.querySelector("a.mount") || null;
    const open = () => openProject(project, cards, selectedCard);
    if (canMoveFrame(openingCard)) {
      moveFrame(openingCard, () => {
        open();
        return stream.querySelector(".viewer-picture");
      });
    } else open();
  }
  function handleProjectClick(event) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest("a.mount, a.company[data-project]");
    if (!link || viewer.open) return;
    const card = link.closest("figure");
    const project = card ? card.querySelector("figcaption strong").textContent.trim() : link.dataset.project;
    if (!isAvailable(project)) return;
    event.preventDefault();
    const history = routeWindow.history;
    history.replaceState({ ...history.state, portfolioScroll: window.scrollY }, "");
    history.pushState({ portfolioSession: session }, "", routeURL(project));
    syncRoute(card, event.detail > 0);
  }
  // popstate and hashchange can both fire for a single traversal.
  let scheduled = false;
  function scheduleRoute() {
    returning = false;
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; syncRoute(); });
  }
  routeWindow.addEventListener("popstate", scheduleRoute);
  routeWindow.addEventListener("hashchange", scheduleRoute);
  gallery.addEventListener("click", handleProjectClick);
  experience.addEventListener("click", handleProjectClick);
  reviewReady.then(() => { wireProjectLinks(); syncRoute(); });
  function finishClose() {
    viewer.close();
    for (const image of stream.querySelectorAll("[data-review-image]")) reviewImages.unobserve(image);
    stream.replaceChildren();
  }
  async function closeProject() {
    if (frameTransition) await frameTransition.finished;
    if (!viewer.classList.contains("is-visible")) return;
    const first = stream.querySelector(".viewer-picture");
    if (canMoveFrame(openingCard) && canMoveFrame(first)) {
      moveFrame(first, () => {
        viewer.classList.remove("is-visible");
        finishClose();
        return openingCard;
      });
    } else {
      viewer.classList.remove("is-visible");
      const transitions = viewer.getAnimations().filter(animation => animation.transitionProperty === "opacity");
      await Promise.allSettled(transitions.map(animation => animation.finished));
      finishClose();
    }
  }
  viewer.querySelector("form").addEventListener("submit", async event => {
    event.preventDefault();
    if (closing || returning) return;
    const history = routeWindow.history;
    if (history.state?.portfolioSession === session) {
      returning = true;
      history.back();
    } else {
      const target = companyLinks.get(activeProject) || cardsFor(activeProject)[0]?.querySelector("a.mount");
      history.replaceState(null, "", routeURL(null));
      await syncRoute();
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    }
  });
  viewer.addEventListener("cancel", event => event.preventDefault());
}
