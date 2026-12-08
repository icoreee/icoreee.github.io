(() => {
  const selector = ".case-story video";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) target.pause();
      else if (!motion.matches) target.play().catch(() => {});
    }
  }, { threshold: 0.25 });
  function register(container, add) {
    for (const clip of container.querySelectorAll(selector)) {
      if (add) observer.observe(clip);
      else {
        observer.unobserve(clip);
        clip.pause();
      }
    }
  }
  register(document, true);
  const stream = document.querySelector(".viewer-stream");
  if (stream) new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.removedNodes) if (node.nodeType === 1) register(node, false);
      for (const node of record.addedNodes) if (node.nodeType === 1) register(node, true);
    }
  }).observe(stream, { childList: true });
  motion.addEventListener("change", () => {
    if (motion.matches) document.querySelectorAll(selector).forEach(clip => clip.pause());
  });
})();
