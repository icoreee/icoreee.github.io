async function decryptFile(key, url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Gallery unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
}

function responsiveImages(slides, key) {
  // Share each decrypted file between the feed and the dialog for this visit.
  const urls = new Map();
  const active = new Set();
  const requested = new WeakMap();

  function urlFor(variant) {
    if (!urls.has(variant.id)) {
      const url = decryptFile(key, "img/work/review-images/" + variant.id + ".bin")
        .then(data => URL.createObjectURL(new Blob([data], { type: "image/webp" })))
        .catch(error => { urls.delete(variant.id); throw error; });
      urls.set(variant.id, url);
    }
    return urls.get(variant.id);
  }

  async function fit(image) {
    const slide = slides[image.dataset.reviewImage];
    const pixels = image.clientWidth * window.devicePixelRatio;
    if (!pixels) return;
    const variant = slide.variants.find(item => item.width >= pixels) || slide.variants.at(-1);
    if (requested.get(image) === variant) return;
    requested.set(image, variant);
    try {
      const url = await urlFor(variant);
      if (requested.get(image) !== variant) return;
      image.src = url;
      const link = image.closest("a.mount");
      if (link) link.href = url;
    } catch {
      if (requested.get(image) === variant) requested.delete(image);
    }
  }

  const size = new ResizeObserver(entries => entries.forEach(entry => fit(entry.target)));
  function suspend(image) {
    size.unobserve(image);
    active.delete(image);
    requested.delete(image);
    image.src = slides[image.dataset.reviewImage].thumbnail;
  }
  const visibility = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!target.isConnected) continue;
      if (isIntersecting) {
        active.add(target);
        size.observe(target);
        fit(target);
      } else {
        suspend(target);
      }
    }
  }, { rootMargin: "240px" });

  function watchDensity() {
    matchMedia("(resolution: " + window.devicePixelRatio + "dppx)").addEventListener("change", () => {
      active.forEach(fit);
      watchDensity();
    }, { once: true });
  }
  watchDensity();
  return {
    observe(image) {
      image.src = slides[image.dataset.reviewImage].thumbnail;
      visibility.observe(image);
    },
    unobserve(image) {
      visibility.unobserve(image);
      suspend(image);
    }
  };
}

export async function unlockHops(fragment) {
  const cards = [...document.querySelectorAll("[data-private-slide]")];
  try {
    if (!/^[\w-]{43}$/.test(fragment)) throw new Error("Missing key");
    const raw = atob(fragment.replace(/-/g, "+").replace(/_/g, "/"));
    const key = await crypto.subtle.importKey("raw", Uint8Array.from(raw, c => c.charCodeAt(0)), "AES-GCM", false, ["decrypt"]);
    const data = await decryptFile(key, "img/work/review-images/index.bin");
    const slides = JSON.parse(new TextDecoder().decode(data));
    const images = responsiveImages(slides, key);
    for (const slide of slides) slide.thumbnail = "data:image/webp;base64," + slide.preview;
    for (const card of cards) {
      const index = Number(card.dataset.privateSlide);
      const slide = slides[index];
      const link = document.createElement("a");
      const image = new Image(slide.width, slide.height);
      link.href = slide.thumbnail;
      link.className = "mount";
      link.setAttribute("aria-label", "Enlarge Hops — " + slide.caption);
      image.dataset.reviewImage = index;
      image.decoding = "async";
      image.alt = slide.alt;
      link.append(image);
      card.querySelector(".private-preview").replaceWith(link);
      card.querySelector("figcaption span").textContent = slide.caption;
      images.observe(image);
    }
    const gallery = document.querySelector(".gallery");
    const reviewOrder = [...gallery.children].sort((a, b) =>
      Number(a.dataset.reviewOrder ?? Infinity) - Number(b.dataset.reviewOrder ?? Infinity));
    gallery.append(...reviewOrder);
    const company = document.querySelector('.company[data-project="Hops"]');
    company.href = "#hops-work";
    company.removeAttribute("target");
    company.setAttribute("aria-haspopup", "dialog");
    return images;
  } catch {
    const notice = cards[0]?.querySelector("figcaption span");
    if (notice) notice.textContent = "Private link unavailable";
  }
}
