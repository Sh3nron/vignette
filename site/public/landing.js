// The landing page's script, built on three React Bits pieces, all ported to plain modules:
//   Metallic Paint    paints the gold words (<em data-gold>) as liquid metal ("gold" preset). Where
//                     WebGL2 isn't available they keep their plain gold-gradient type.
//   Magic Bento       lights up the panel grids (.bento) under the pointer.
//   Animated Content  eases each [data-animate] block into view as it scrolls on.
// And the screenshot viewer (lightbox.js), recycled from the gallery's own.
import { animatedContent } from "/animated-content.js";
import { lightbox } from "/lightbox.js";
import { magicBento } from "/magic-bento.js";
import { metallicPaint } from "/metallic-paint.js";

// The preset's own settings (https://reactbits.dev/animations/metallic-paint?preset=gold), with the
// flow slowed to 30% and the pointer tilt halved so the metal drifts rather than churns.
const gold = { color: "#f2c46b", dispersion: 0.15, scale: 0.7, floor: 0.3, speed: 0.3, mouseTilt: 0.25 };

const webgl2 = (() => {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
})();

function paint(word) {
  const style = getComputedStyle(word);
  const size = parseFloat(style.fontSize);
  const text = word.dataset.text ?? word.textContent.trim();
  word.dataset.text = text;
  word.dataset.size = String(size);
  word.querySelector(".gold-paint")?.remove();

  // Hold the type back while the metal is made, so there is no flash of the plain gradient.
  if (word.dataset.state !== "live") word.dataset.state = "wait";
  const holder = document.createElement("span");
  holder.className = "gold-paint";
  holder.setAttribute("aria-hidden", "true");
  word.append(holder);

  const giveUp = () => {
    holder.remove();
    word.dataset.state = "static";
  };
  const timer = setTimeout(() => word.dataset.state === "wait" && giveUp(), 5000);
  holder.addEventListener(
    "metallic-ready",
    () => {
      clearTimeout(timer);
      word.dataset.state = "live";
    },
    { once: true },
  );

  const metal = metallicPaint(holder, {
    ...gold,
    text,
    fontFamily: style.fontFamily,
    fontWeight: Number(style.fontWeight) || 700,
    sizeToFont: size,
    // Pin the metal's baseline and starting edge to the live text's, whatever the font's metrics.
    onPlace: ({ width, height, baseline, originX }) => {
      const probe = document.createElement("span");
      probe.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      word.append(probe);
      const box = word.getBoundingClientRect();
      const baselineY = probe.getBoundingClientRect().bottom - box.top;
      probe.remove();
      holder.style.left = `${width / 2 - originX}px`;
      holder.style.top = `${baselineY - baseline + height / 2}px`;
    },
    // The metal tilts toward the pointer anywhere over its section, not only over the word.
    pointerTarget: word.closest(".hero, .close") ?? holder,
  });
  if (!metal) {
    clearTimeout(timer);
    giveUp();
    return;
  }
  word._metal = metal;
}

function start(word) {
  paint(word);
  // The type scales with the window, so the metal is redrawn at the new size.
  let wait;
  addEventListener("resize", () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      const size = parseFloat(getComputedStyle(word).fontSize);
      if (Math.abs(size - Number(word.dataset.size)) < 1 || !word._metal) return;
      word._metal.destroy();
      paint(word);
    }, 250);
  });
}

if (webgl2) {
  const later = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        later.unobserve(entry.target);
        start(entry.target);
      }
    },
    { rootMargin: "600px 0px" },
  );
  for (const word of document.querySelectorAll("em[data-gold]")) later.observe(word);
}

for (const grid of document.querySelectorAll("[data-bento]")) magicBento(grid);

for (const block of document.querySelectorAll("[data-animate]")) {
  animatedContent(block, {
    distance: Number(block.dataset.distance ?? 60),
    stagger: Number(block.dataset.stagger ?? 0),
    delay: Number(block.dataset.delay ?? 0),
  });
}

// Every screenshot opens larger, and they page through as one set whichever section they are in.
lightbox([...document.querySelectorAll(".window img, .phone img")]);
