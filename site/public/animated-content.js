/*
 * Animated Content, ported from React Bits (https://reactbits.dev/animations/animated-content) to a
 * plain browser module: no GSAP, just the Web Animations API. The component is © 2026 David Haz,
 * MIT + Commons Clause License Condition v1.0
 * (https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md): fine to use in a website, not to
 * sell or redistribute on its own. Changes from the original: it keeps the scroll trigger, offset,
 * scale, blur, stagger and delay, but not scrub, wipe, tilt or disappearing; `power3.out` is its
 * cubic-bezier equivalent.
 *
 * An element slides in from `distance` pixels away and fades up as its top edge reaches the lower
 * part of the screen. With `stagger`, its children arrive one after another instead.
 */

const POWER3_OUT = "cubic-bezier(0.215, 0.61, 0.355, 1)";

/**
 * @param {Element} el
 * @param {{ distance?: number, direction?: "vertical" | "horizontal", reverse?: boolean,
 *   duration?: number, delay?: number, stagger?: number, staggerFrom?: "start" | "center" | "end",
 *   initialOpacity?: number, scale?: number, blur?: number, threshold?: number }} options
 */
export function animatedContent(el, options = {}) {
  const {
    distance = 100,
    direction = "vertical",
    reverse = false,
    duration = 0.8,
    delay = 0,
    stagger = 0,
    staggerFrom = "start",
    initialOpacity = 0,
    scale = 1,
    blur = 0,
    threshold = 0.1,
  } = options;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;

  const targets = stagger > 0 && el.children.length ? [...el.children] : [el];
  const axis = direction === "horizontal" ? "X" : "Y";
  const offset = distance * (reverse ? -1 : 1);
  const from = {
    opacity: initialOpacity,
    transform: `translate${axis}(${offset}px) scale(${scale})`,
    ...(blur > 0 ? { filter: `blur(${blur}px)` } : {}),
  };
  const to = {
    opacity: 1,
    transform: `translate${axis}(0px) scale(1)`,
    ...(blur > 0 ? { filter: "blur(0px)" } : {}),
  };

  const order = (index) => {
    const last = targets.length - 1;
    if (staggerFrom === "end") return last - index;
    if (staggerFrom === "center") return Math.abs(index - last / 2);
    return index;
  };

  // Each piece waits at its starting frame (paused, filled backwards) until the element scrolls in.
  const animations = targets.map((target, index) => {
    const animation = target.animate([from, to], {
      duration: duration * 1000,
      delay: (delay + order(index) * stagger) * 1000,
      easing: POWER3_OUT,
      fill: "both",
    });
    animation.pause();
    return animation;
  });

  // The top edge crossing (1 - threshold) of the viewport height, as the original's ScrollTrigger does.
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      for (const animation of animations) {
        animation.play();
        // Finished, the element already looks as it normally does, so the animation is dropped and
        // hovers and layout are left untouched.
        animation.finished.then(() => animation.cancel()).catch(() => {});
      }
    },
    { rootMargin: `0px 0px -${Math.round(threshold * 100)}% 0px` },
  );
  observer.observe(el);

  return {
    destroy() {
      observer.disconnect();
      for (const animation of animations) animation.cancel();
    },
  };
}
