// Only the fragment of a private review URL contains the decryption key.
export async function unlockHops(fragment) {
  const cards = [...document.querySelectorAll("[data-private-slide]")];
  try {
    if (!/^[\w-]{43}$/.test(fragment)) throw new Error("Missing key");
    const raw = atob(fragment.replace(/-/g, "+").replace(/_/g, "/"));
    const key = await crypto.subtle.importKey("raw", Uint8Array.from(raw, c => c.charCodeAt(0)), "AES-GCM", false, ["decrypt"]);
    const response = await fetch("img/work/hops-review.bin");
    if (!response.ok) throw new Error("Gallery unavailable");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
    const manifestLength = new DataView(plain).getUint32(0);
    const slides = JSON.parse(new TextDecoder().decode(new Uint8Array(plain, 4, manifestLength)));
    let offset = 4 + manifestLength;
    const links = slides.map(slide => {
      const link = document.createElement("a");
      const image = new Image(slide.width, slide.height);
      const data = new Uint8Array(plain, offset, slide.length);
      offset += slide.length;
      link.href = URL.createObjectURL(new Blob([data], { type: "image/webp" }));
      link.className = "mount";
      link.setAttribute("aria-label", "Enlarge Hops — " + slide.caption);
      image.loading = "lazy";
      image.decoding = "async";
      image.alt = slide.alt;
      image.src = link.href;
      link.append(image);
      return link;
    });
    for (const card of cards) {
      const index = Number(card.dataset.privateSlide);
      card.querySelector(".private-preview").replaceWith(links[index]);
      card.querySelector("figcaption span").textContent = slides[index].caption;
    }
    const gallery = document.querySelector(".gallery");
    const reviewOrder = [...gallery.children].sort((a, b) =>
      Number(a.dataset.reviewOrder ?? Infinity) - Number(b.dataset.reviewOrder ?? Infinity));
    gallery.append(...reviewOrder);
    const company = document.querySelector('.company[data-project="Hops"]');
    company.href = "#hops-work";
    company.removeAttribute("target");
    company.setAttribute("aria-haspopup", "dialog");
  } catch {
    const notice = cards[0]?.querySelector("figcaption span");
    if (notice) notice.textContent = "Private link unavailable";
  }
}
