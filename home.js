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

const phoneLayout = matchMedia("(max-width: 650px)");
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
  reviewReady = import("./hops-review.js?v=b33dc005c70e").then(async module => {
    reviewImages = await module.unlockHops(fragment);
  }).catch(() => {});
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const portrait = document.querySelector(".print");
const reverse = portrait.querySelector(".print-back");
portrait.disabled = false;

portrait.addEventListener("click", () => {
  const flipped = portrait.getAttribute("aria-pressed") !== "true";
  portrait.setAttribute("aria-pressed", String(flipped));
  reverse.setAttribute("aria-hidden", String(!flipped));
  portrait.setAttribute("aria-label", flipped
    ? `${reverse.querySelector("title").textContent} Flip back to the portrait.`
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

function setupAnalytics(routeWindow, scroller) {
  // Only the public URL or the /full shell may host the tracker. The inner
  // review document carries the access key and must never be tracked directly.
  if (routeWindow !== window.top || routeWindow.location.hostname !== "frolov.work" ||
      new URLSearchParams(routeWindow.location.search).has("review")) return () => {};

  const script = routeWindow.document.createElement("script");
  script.src = "https://cloud.umami.is/script.js";
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.dataset.websiteId = "f3fbbc55-64c1-4a8a-baa3-b55ad7ecd0a9";
  script.dataset.excludeSearch = "true";
  script.dataset.excludeHash = "true";
  script.dataset.autoPageview = "false";
  script.dataset.doNotTrack = "true";

  // Keep the first view and deep-link events in order even on a slow connection.
  const ready = new Promise(resolve => {
    script.onload = () => resolve(routeWindow.umami);
    script.onerror = () => resolve(null);
  });
  routeWindow.document.head.append(script);
  ready.then(umami => umami?.track());
  // A /full visit can fall back to the public gallery if access fails.
  const eventsReady = Promise.all([ready, reviewReady]);
  function track(name, data) {
    eventsReady.then(([umami]) => umami?.track(name, {
      nda_images: reviewImages ? "visible" : "hidden",
      ...data,
    }));
  }

  function depthTracker(element, name, data) {
    let next = 25;
    return () => {
      if (next > 100) return;
      const range = element.scrollHeight - element.clientHeight;
      if (range <= 0) return;
      while (next <= 100 && element.scrollTop + 1 >= range * next / 100) {
        track(name, { ...data, depth: next });
        next += 25;
      }
    };
  }

  const feedDepth = depthTracker(document.scrollingElement, "portfolio_scroll");
  window.addEventListener("scroll", () => {
    if (!viewer.open) feedDepth();
  }, { passive: true });

  let projectDepth;
  scroller.addEventListener("scroll", () => {
    if (viewer.open) projectDepth?.();
  }, { passive: true });

  return (project, card) => {
    // Use stable public identifiers, never private captions or image URLs.
    const image = card?.id || (card?.hasAttribute("data-private-slide") ? "hops-" + card.dataset.privateSlide : null);
    track("project_open", image ? { project, image } : { project });
    projectDepth = depthTracker(scroller, "project_scroll", { project });
  };
}

if (typeof viewer.showModal === "function") {
  const gallery = document.querySelector(".gallery");
  const title = viewer.querySelector("#viewer-title");
  const stream = viewer.querySelector(".viewer-stream");

  const header = viewer.querySelector(".viewer-header");
  const scroller = viewer.querySelector(".viewer-scroll");
  viewer.addEventListener("keydown", () => scroller.removeAttribute("data-pointer-open"));
  const closeButton = viewer.querySelector(".viewer-close");
  let directionStart = 0;
  function resetHeader() {
    header.removeAttribute("data-scroll-hidden");
    directionStart = Math.max(0, scroller.scrollTop);
  }
  function syncHeader() {
    const y = Math.max(0, scroller.scrollTop);
    header.style.setProperty("--header-shade", Math.min(1, y / 32));
    if (!phoneLayout.matches || !viewer.open) return;
    // Ignore elastic overscroll and small changes of direction at rest.
    const position = Math.min(y, scroller.scrollHeight - scroller.clientHeight);
    const hidden = header.hasAttribute("data-scroll-hidden");
    directionStart = hidden ? Math.max(directionStart, position) : Math.min(directionStart, position);
    if (position === 0 || Math.abs(position - directionStart) >= 8) {
      header.toggleAttribute("data-scroll-hidden", position > directionStart);
      directionStart = position;
    }
  }
  scroller.addEventListener("scroll", syncHeader, { passive: true });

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
    const picture = document.createElement(card.hasAttribute("data-private-slide") ? "div" : "picture");
    picture.className = link.classList.contains("phone-shot") ? "viewer-picture phone-shot" : "viewer-picture";
    for (const source of link.querySelectorAll("source")) picture.append(source.cloneNode(false));
    const image = link.querySelector("img").cloneNode(false);
    picture.append(image);
    const width = Number(image.getAttribute("width"));
    const height = Number(image.getAttribute("height"));
    figure.style.setProperty("--source-width", width + "px");
    figure.style.setProperty("--image-ratio", width / height);

    const caption = document.createElement("figcaption");
    caption.textContent = card.querySelector("figcaption span").textContent;
    figure.append(picture, caption);
    if (image.hasAttribute("data-review-image")) reviewImages.observe(image, true);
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

  function renderGallery(cards, selectedCard) {
    for (const image of stream.querySelectorAll("[data-review-image]")) reviewImages.unobserve(image);
    const ordered = cards.includes(selectedCard)
      ? [selectedCard, ...cards.filter(card => card !== selectedCard)] : cards;
    stream.replaceChildren(...ordered.map(projectFigure));
    syncProjectSize();
  }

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
      renderGallery(cards, selectedCard);
    }
    setPixelRatio();
    scroller.autofocus = mobileView.matches;
    closeButton.autofocus = !mobileView.matches;
    viewer.showModal();
    measureHeader();
    fitPublicImages();
    scroller.scrollTop = 0;
    resetHeader();
    syncHeader();
    // Establish the transparent top-layer state before starting the entrance.
    viewer.getBoundingClientRect();
    viewer.classList.add("is-visible");
    trackOpen(project, selectedCard);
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
  const trackOpen = setupAnalytics(routeWindow, scroller);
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
    const cards = Array.from(gallery.querySelectorAll("figure")).filter(card =>
      card.querySelector("figcaption strong").textContent.trim() === project);
    if (project !== "Hops") return cards;
    if (!phoneLayout.matches) return cards.filter(card => !card.hasAttribute("data-phone-slide"));
    return cards.filter(card => card.hasAttribute("data-phone-order"))
      .sort((a, b) => Number(a.dataset.phoneOrder) - Number(b.dataset.phoneOrder));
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
  phoneLayout.addEventListener("change", () => {
    resetHeader();
    if (viewer.open && activeProject === "Hops") {
      openingCard = null;
      renderGallery(cardsFor("Hops"));
      scroller.scrollTop = 0;
      measureHeader();
      syncHeader();
    }
  });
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
