import { reviewMotion } from "./review-motion.js?v=1d23097fd909";

async function decryptFile(key, url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Gallery unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
}

function canDecode(dataUrl) {
  const image = new Image();
  return new Promise(resolve => {
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = dataUrl;
  });
}

function responsiveImages(slides, key, supportsAvif, supportsWebp) {
  // Share each decrypted file between the feed and the dialog for this visit.
  const urls = new Map();
  const active = new Set();
  const requested = new WeakMap();

  function urlFor(id, type) {
    if (!urls.has(id)) {
      const url = decryptFile(key, "img/work/review-images/" + id + ".bin")
        .then(data => URL.createObjectURL(new Blob([data], { type })))
        .catch(error => { urls.delete(id); throw error; });
      urls.set(id, url);
    }
    return urls.get(id);
  }

  function fit(image) {
    const slide = slides[image.dataset.reviewImage];
    const pixels = image.clientWidth * window.devicePixelRatio;
    if (!pixels) return;
    const variant = slide.variants.find(item => item.width >= pixels) || slide.variants.at(-1);
    if (requested.get(image) === variant) return;
    requested.set(image, variant);
    const candidates = [];
    if (supportsAvif) candidates.push([variant.avif, "image/avif"]);
    if (supportsWebp) candidates.push([variant.id, "image/webp"]);
    candidates.push([slide.jpeg, "image/jpeg"]);

    async function showNext() {
      if (requested.get(image) !== variant) return;
      const next = candidates.shift();
      if (!next) {
        image.onerror = null;
        requested.delete(image);
        return;
      }
      try {
        const url = await urlFor(...next);
        if (requested.get(image) !== variant) return;
        image.onerror = showNext;
        image.src = url;
      } catch {
        return showNext();
      }
    }
    showNext();
  }

  const motion = reviewMotion(urlFor);
  const size = new ResizeObserver(entries => entries.forEach(entry => fit(entry.target)));
  function onVisibility(entries) {
    for (const { target, isIntersecting } of entries) {
      if (!target.isConnected) continue;
      if (isIntersecting) {
        active.add(target);
        size.observe(target);
        fit(target);
      } else {
        size.unobserve(target);
        active.delete(target);
      }
    }
  }
  // Fetch ahead in each scroll container. Native lazy loading controls decoding.
  const ahead = { rootMargin: "1500px 0px" };
  const feed = new IntersectionObserver(onVisibility, ahead);
  const dialog = new IntersectionObserver(onVisibility, { ...ahead, root: document.querySelector(".viewer-scroll") });

  function watchDensity() {
    matchMedia("(resolution: " + window.devicePixelRatio + "dppx)").addEventListener("change", () => {
      active.forEach(fit);
      watchDensity();
    }, { once: true });
  }
  watchDensity();
  return {
    observe(image, inDialog = false) {
      if (image.parentElement.classList.contains("phone-shot")) {
        const screen = document.createElement("span");
        screen.className = "phone-screen";
        image.replaceWith(screen);
        screen.append(image);
      }
      (inDialog ? dialog : feed).observe(image);
      const slide = slides[image.dataset.reviewImage];
      if (slide.phoneVideo) motion.add(image, slide, inDialog);
    },
    unobserve(image) {
      motion.remove(image);
      dialog.unobserve(image);
      size.unobserve(image);
      active.delete(image);
      requested.delete(image);
      image.onerror = null;
    }
  };
}

export async function unlockHops(fragment) {
  const cards = [...document.querySelectorAll("[data-private-slide]")];
  try {
    if (!/^[\w-]{43}$/.test(fragment)) throw new Error("Missing key");
    const raw = atob(fragment.replace(/-/g, "+").replace(/_/g, "/"));
    const key = await crypto.subtle.importKey("raw", Uint8Array.from(raw, c => c.charCodeAt(0)), "AES-GCM", false, ["decrypt"]);
    const data = await decryptFile(key, "img/work/review-images/index-24e252731dff.bin");
    const slides = JSON.parse(new TextDecoder().decode(data));
    const [avif, webp] = await Promise.all([
      canDecode("data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUEAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAABAAAAAQAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBIAAAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIOAR9pAQ0GkAyExeCYwTCSSSTIIAAkD61sYLOeKA="),
      canDecode("data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoEAAQAAgA0JaQAA3AA/vv9UAA=")
    ]);
    const images = responsiveImages(slides, key, avif, webp);
    for (const card of cards) {
      const index = Number(card.dataset.privateSlide);
      const slide = slides[index];
      const link = document.createElement("a");
      const image = new Image(slide.width, slide.height);
      link.href = "#hops";
      link.className = card.hasAttribute("data-phone-slide") ? "mount phone-shot" : "mount";
      link.setAttribute("aria-label", "Enlarge Hops — " + slide.caption);
      image.dataset.reviewImage = index;
      image.loading = "lazy";
      image.decoding = "async";
      image.alt = slide.alt;
      link.append(image);
      card.querySelector(".private-preview").replaceWith(link);
      card.querySelector("figcaption span").textContent = slide.caption;
      if (!card.hidden) images.observe(image);
    }
    const gallery = document.querySelector(".gallery");
    const reviewOrder = [...gallery.children].sort((a, b) =>
      Number(a.dataset.reviewOrder ?? Infinity) - Number(b.dataset.reviewOrder ?? Infinity));
    gallery.append(...reviewOrder);
    const company = document.querySelector('.company[data-project="Hops"]');
    company.href = "#hops";
    company.removeAttribute("target");
    company.setAttribute("aria-haspopup", "dialog");
    return images;
  } catch {
    const notice = cards[0]?.querySelector("figcaption span");
    if (notice) notice.textContent = "Private link unavailable";
  }
}
