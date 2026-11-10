/**
 * Screenshot viewer for the landing page, recycled from the gallery's own viewer
 * (src/client/gallery.ts) so the two feel the same: the screenshot morphs out of where it sits on
 * the page and flies back when closed; the next or previous one slides in from the side it lies
 * on; arrows, Home/End, Esc and swipes work; on touch the screenshot follows the finger, sideways
 * to move through them and down to put it away. The URL hash ("#shot-editor") is the single source
 * of truth, so a link opens a screenshot and the back button closes it.
 *
 * Every screenshot on the page is one sequence, in page order, wherever it sits.
 */

const ease = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const easeIn = "cubic-bezier(0.4, 0, 1, 1)";
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;

const icon = (d) => `<svg class="vi" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" /></svg>`;
const ICONS = {
  close: "M18 6 6 18M6 6l12 12",
  prev: "M15 18l-6-6 6-6",
  next: "M9 18l6-6-6-6",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
};

export function lightbox(images) {
  if (!images.length) return;

  // Each screenshot becomes a button that opens it, with a small expand mark on hover.
  const shots = images.map((img) => {
    const src = img.currentSrc || img.src;
    const name = new URL(src, location.href).pathname
      .split("/")
      .pop()
      .replace(/\.\w+$/, "");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "zoom";
    button.setAttribute("aria-label", `Enlarge screenshot: ${img.alt}`);
    img.before(button);
    button.append(img);
    if (!img.closest(".phone"))
      button.insertAdjacentHTML("beforeend", `<span class="zoom-mark">${icon(ICONS.expand)}</span>`);
    return { id: `shot-${name}`, src, alt: img.alt, thumb: img, button };
  });

  const viewer = document.createElement("div");
  viewer.className = "viewer";
  viewer.hidden = true;
  viewer.setAttribute("role", "dialog");
  viewer.setAttribute("aria-modal", "true");
  viewer.setAttribute("aria-label", "Screenshot viewer");
  viewer.innerHTML = `
    <div class="viewer-bar">
      <span class="counter"></span>
      <div class="actions">
        <button type="button" class="icon-btn" data-close aria-label="Close" title="Close (Esc)">${icon(ICONS.close)}</button>
      </div>
    </div>
    <div class="vstage">
      <button type="button" class="nav prev" aria-label="Previous screenshot" title="Previous (←)">${icon(ICONS.prev)}</button>
      <figure class="frame"><img alt="" draggable="false" /></figure>
      <button type="button" class="nav next" aria-label="Next screenshot" title="Next (→)">${icon(ICONS.next)}</button>
      <p class="caption"></p>
    </div>`;
  document.body.append(viewer);

  const $ = (selector) => viewer.querySelector(selector);
  const stage = $(".vstage");
  const frame = $(".frame");
  const img = frame.querySelector("img");
  const counter = $(".counter");
  const caption = $(".caption");
  const background = () => document.querySelectorAll("body > :not(.viewer)");
  let index = -1;

  const target = () => shots.findIndex((s) => s.id === location.hash.slice(1));

  /** Puts screenshot `i` in the viewer, or closes it when there is no such screenshot. */
  function show(i) {
    const opening = i >= 0 && index < 0;
    viewer.hidden = i < 0;
    document.body.classList.toggle("locked", i >= 0);
    for (const el of background()) el.inert = i >= 0;
    index = i;
    const s = shots[i];
    if (!s) return resetDrag();
    img.src = s.src;
    img.alt = s.alt;
    counter.textContent = `${i + 1} / ${shots.length}`;
    caption.textContent = s.alt;
    for (const n of [shots[i + 1], shots[i - 1]]) if (n) new Image().src = n.src;
    if (opening) $("[data-close]").focus({ preventScroll: true });
  }

  /** Resolves once an image can be painted, or after a short wait so a slow one never stalls. */
  const ready = (el) => Promise.race([el.decode().catch(() => {}), new Promise((r) => setTimeout(r, 250))]);

  /** Brings a screenshot into view and returns keyboard focus to it. */
  function present(s) {
    s.thumb.scrollIntoView({ block: "center", behavior: "instant" });
    s.button.focus({ preventScroll: true });
  }

  /** Opens or closes the viewer with the screenshot flying between its place on the page and the stage. */
  function morph(to) {
    const opening = to >= 0;
    const s = shots[opening ? to : index];
    if (!s || !document.startViewTransition || reduced.matches) {
      show(to);
      if (!opening && s) present(s);
      // No view transitions here: the viewer fades in instead. Never a CSS animation toggled by a
      // class: removing the class when a transition ends would replay it.
      if (opening && !reduced.matches)
        viewer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: ease });
      return;
    }
    root.classList.toggle("closing", !opening);
    if (opening) s.thumb.style.viewTransitionName = "photo";
    const transition = document.startViewTransition(async () => {
      if (opening) {
        s.thumb.style.viewTransitionName = "";
        show(to);
        await ready(img);
      } else {
        show(to);
        present(s);
        s.thumb.style.viewTransitionName = "photo";
        await ready(s.thumb);
      }
    });
    void transition.finished.finally(() => {
      s.thumb.style.viewTransitionName = "";
      root.classList.remove("closing");
    });
  }

  /** The next screenshot slides in from the side it lies on. */
  function slide(direction) {
    if (!direction || reduced.matches) return;
    frame.animate(
      [
        { opacity: 0, translate: `${direction * 56}px 0` },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 420, easing: ease },
    );
  }

  /** Reacts to the hash: open, close, or step to another screenshot. */
  function route() {
    const from = index;
    const to = target();
    if (from === to) return;
    if (from < 0 || to < 0) return morph(to);
    const n = shots.length;
    show(to);
    slide(to === (from + 1) % n ? 1 : to === (from - 1 + n) % n ? -1 : 0);
  }

  // Steps from the address, which changes at once, so quick key presses never step from a stale place.
  const go = (step) => {
    const at = target();
    if (at >= 0) location.replace(`#${shots[(at + step + shots.length) % shots.length].id}`);
  };
  const close = () => {
    history.replaceState(null, "", location.pathname + location.search);
    route();
  };

  for (const s of shots) s.button.addEventListener("click", () => (location.hash = s.id));
  $(".prev").onclick = () => go(-1);
  $(".next").onclick = () => go(1);
  $("[data-close]").onclick = close;
  // A click on the empty backdrop puts the screenshot away, as in most viewers.
  stage.addEventListener("click", (e) => (e.target === stage || e.target === caption) && close());
  addEventListener("hashchange", route);
  addEventListener("keydown", (e) => {
    if (index < 0 || e.metaKey || e.ctrlKey || e.altKey) return;
    const actions = {
      ArrowLeft: () => go(-1),
      ArrowRight: () => go(1),
      Home: () => location.replace(`#${shots[0].id}`),
      End: () => location.replace(`#${shots[shots.length - 1].id}`),
      Escape: close,
    };
    if (actions[e.key]) {
      e.preventDefault();
      actions[e.key]();
    } else if (e.key === "Tab") {
      // Keep focus on the viewer's three buttons while it is open.
      const stops = [...viewer.querySelectorAll("button")];
      const at = stops.indexOf(document.activeElement);
      const next = stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length];
      e.preventDefault();
      next.focus();
    }
  });

  // ——— Touch: the screenshot follows the finger ———

  let start;
  let axis;
  let dx = 0;
  let dy = 0;
  const zoomed = () => (visualViewport?.scale ?? 1) > 1.01;
  visualViewport?.addEventListener("resize", () => viewer.classList.toggle("zoomed", zoomed()));

  function resetDrag() {
    frame.style.translate = frame.style.scale = "";
    viewer.style.removeProperty("--pull");
    viewer.classList.remove("dragging");
  }

  stage.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length > 1 || zoomed()) return (start = undefined);
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, t: e.timeStamp };
      axis = undefined;
      dx = dy = 0;
    },
    { passive: true },
  );

  stage.addEventListener(
    "touchmove",
    (e) => {
      if (!start || e.touches.length > 1) return;
      const t = e.touches[0];
      dx = t.clientX - start.x;
      dy = t.clientY - start.y;
      axis ??= Math.hypot(dx, dy) < 8 ? undefined : Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (!axis) return;
      viewer.classList.add("dragging");
      if (axis === "x") frame.style.translate = `${dx}px 0`;
      else {
        // Only downwards pulls it away; upwards resists.
        const pull = Math.max(0, dy);
        const lift = Math.min(0, dy) / 4;
        frame.style.translate = `${dx / 3}px ${pull + lift}px`;
        frame.style.scale = String(1 - Math.min(pull / 1600, 0.15));
        viewer.style.setProperty("--pull", String(Math.min(pull / 320, 1)));
      }
    },
    { passive: true },
  );

  stage.addEventListener("touchend", (e) => {
    if (!start || !axis) return (start = undefined);
    const speed = (axis === "x" ? Math.abs(dx) : dy) / Math.max(1, e.timeStamp - start.t);
    start = undefined;
    if (axis === "x" && (Math.abs(dx) > 70 || (Math.abs(dx) > 24 && speed > 0.45))) {
      // Throw the current screenshot the rest of the way, then the next one slides in behind it.
      const away = frame.animate([{ translate: `${Math.sign(dx) * innerWidth * 0.4}px 0`, opacity: 0 }], {
        duration: 140,
        easing: easeIn,
        fill: "forwards",
      });
      void away.finished.then(() => {
        resetDrag();
        go(dx < 0 ? 1 : -1);
        route();
        away.cancel();
      });
      return;
    }
    if (axis === "y" && (dy > 120 || (dy > 40 && speed > 0.5))) return close();
    // Not far enough: settle back.
    const from = { translate: frame.style.translate || "0 0", scale: frame.style.scale || "1" };
    resetDrag();
    if (!reduced.matches)
      frame.animate([from, { translate: "0 0", scale: "1" }], { duration: 300, easing: ease });
  });

  // ——— Mouse: the controls step aside while you look ———

  let idle;
  const wake = () => {
    viewer.classList.remove("idle");
    clearTimeout(idle);
    idle = setTimeout(() => {
      const busy = viewer.matches(":has(.viewer-bar:hover, .nav:hover, :focus-visible)");
      if (!viewer.hidden && !busy) viewer.classList.add("idle");
    }, 2600);
  };
  viewer.addEventListener("pointermove", (e) => e.pointerType === "mouse" && wake());
  viewer.addEventListener("pointerdown", wake);
  addEventListener("keydown", wake);

  // A shared link to one screenshot opens straight into it.
  show(target());
}
