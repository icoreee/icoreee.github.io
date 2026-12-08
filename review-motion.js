// Only the unlocked portfolio instantiates these players. The still underneath
// provides the full composition, including the two phones flanking the clip.
export function reviewMotion(urlFor) {
  const players = new Map();
  const viewer = document.querySelector(".viewer");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const player = players.get(entry.target);
      if (!player) continue;
      player.visible = entry.isIntersecting && entry.intersectionRatio >= 0.12;
      sync(player);
    }
  }, { threshold: [0, 0.12] });

  function canRun(p) {
    return p.visible && p.frame.isConnected && !document.hidden &&
      viewer.open === p.inDialog && !reduced.matches;
  }
  function nextFormat(p, source) {
    if (!source || p.source !== source) return;
    p.source = null;
    p.video.hidden = true;
    p.video.removeAttribute("src");
    p.video.load();
    if (p.candidates.length) sync(p);
    else p.failed = true;
  }
  function sync(p) {
    if (p.failed) return;
    if (!canRun(p)) {
      p.video.pause();
      if (reduced.matches) p.video.hidden = true;
      return;
    }
    if (!p.video.hasAttribute("src")) {
      if (p.source) return;
      const source = p.candidates.shift();
      p.source = source;
      urlFor(source.id, source.type).then(url => {
        if (!p.frame.isConnected || p.source !== source) return;
        p.video.src = url;
        sync(p);
      }).catch(() => nextFormat(p, source));
      return;
    }
    const source = p.source;
    if (p.video.paused) p.video.play().catch(error => {
      if (p.source !== source || error.name === "AbortError") return;
      if (error.name === "NotAllowedError") p.video.hidden = true;
      else nextFormat(p, source);
    });
  }
  const syncAll = () => players.forEach(sync);
  document.addEventListener("visibilitychange", syncAll);
  reduced.addEventListener("change", syncAll);
  new MutationObserver(syncAll).observe(viewer, { attributes: true, attributeFilter: ["open"] });

  return {
    add(image, slide, inDialog) {
      const frame = image.parentElement;
      const video = document.createElement("video");
      video.className = "review-phone-video";
      video.hidden = true;
      video.muted = video.defaultMuted = true;
      video.playsInline = video.loop = true;
      video.preload = "none";
      video.setAttribute("aria-label", "Voice mode listening, then streaming a reply");
      const candidates = [];
      if (slide.phoneVideoWebm && video.canPlayType('video/webm; codecs="vp9"')) {
        candidates.push({ id: slide.phoneVideoWebm, type: "video/webm" });
      }
      candidates.push({ id: slide.phoneVideo, type: "video/mp4" });
      const p = {frame, video, inDialog, candidates, source:null, visible:false, failed:false};
      players.set(frame, p);
      frame.classList.add("review-phone-frame");
      frame.append(video);
      video.addEventListener("playing", () => { video.hidden = !canRun(p); });
      video.addEventListener("error", () => {
        if (video.error && video.hasAttribute("src")) nextFormat(p, p.source);
      });
      observer.observe(frame);
    },
    remove(image) {
      const frame = image.parentElement;
      const p = players.get(frame);
      if (!p) return;
      observer.unobserve(frame);
      players.delete(frame);
      p.video.pause();
    }
  };
}
