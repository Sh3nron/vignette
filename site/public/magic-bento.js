/*
 * Magic Bento's behaviour, ported from React Bits (https://reactbits.dev/components/magic-bento) to a
 * plain browser module so the landing page can use it without React or a build step. The component
 * is © 2026 David Haz, MIT + Commons Clause License Condition v1.0
 * (https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md): fine to use in a website, not to
 * sell or redistribute on its own. Changes from the original: it enhances markup that is already on
 * the page (cells holding cards) instead of rendering it, the grid itself is plain CSS, and the
 * stars and demo visuals are left out.
 *
 * What it adds: a spotlight and a glowing border that follow the pointer across the whole grid,
 * spring-driven tilt and magnetism, a press squish, a ripple of light on click, and a staggered
 * entrance the first time the grid scrolls into view.
 */

const TILT = 6;
const MAGNET = 6;
const STAGGER = 80;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** @param {HTMLElement} root a grid of `.magic-bento__cell` elements, each holding a `.magic-bento__card`. */
export function magicBento(root, options = {}) {
  const s = {
    glow: [242, 196, 107],
    spotlightRadius: 300,
    enableBorderGlow: true,
    enableSpotlight: true,
    enableTilt: true,
    enableMagnetism: true,
    clickEffect: true,
    intro: true,
    ...options,
  };
  const cells = [...root.querySelectorAll(".magic-bento__cell")];
  const cards = cells.map((cell) => cell.querySelector(".magic-bento__card"));
  if (!cards.length || cards.some((card) => !card)) return null;

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const motion = !reduced;
  const playIntro = motion && s.intro;

  // The light, rim and border are drawn by spans, added here so the page works without script.
  for (const card of cards) {
    if (s.enableSpotlight) {
      const light = document.createElement("span");
      light.className = "magic-bento__light";
      card.prepend(light);
    }
    for (const name of ["rim", "border"]) {
      const layer = document.createElement("span");
      layer.className = `magic-bento__${name}`;
      card.append(layer);
    }
  }
  root.style.setProperty("--mb-glow-rgb", s.glow.join(", "));
  root.style.setProperty("--mb-spot-size", `${Math.max(40, s.spotlightRadius)}px`);
  root.style.setProperty("--mb-border-size", `${Math.round(Math.max(40, s.spotlightRadius) * 0.75)}px`);
  if (motion) root.dataset.motion = "";
  if (playIntro) root.dataset.intro = "";

  const pointer = { x: -1e5, y: -1e5, inside: false, down: -1 };
  const light = { x: -1e5, y: -1e5, near: 0, ready: false };
  const states = cards.map(() => ({
    hot: 0,
    rx: 0,
    ry: 0,
    tx: 0,
    ty: 0,
    vrx: 0,
    vry: 0,
    vtx: 0,
    vty: 0,
    press: 1,
    vpress: 0,
    active: false,
    written: {},
  }));
  const wave = { x: 0, y: 0, t: -1, duration: 1.1, reach: 800 };
  let rects = [];
  let bounds = null;
  let dirty = true;
  let raf = 0;
  let last = 0;
  let visible = true;
  let entered = !playIntro;
  let settleTimer = 0;
  let introTimer = 0;

  const write = (element, state, name, value) => {
    if (state.written[name] === value) return;
    state.written[name] = value;
    element.style.setProperty(name, value);
  };

  const measure = () => {
    dirty = false;
    bounds = root.getBoundingClientRect();
    rects = cells.map((cell) => cell.getBoundingClientRect());
  };

  const startWave = (x, y, duration) => {
    if (!motion || !bounds) return;
    wave.x = x;
    wave.y = y;
    wave.t = 0;
    wave.duration = duration;
    wave.reach =
      Math.max(
        Math.hypot(x - bounds.left, y - bounds.top),
        Math.hypot(x - bounds.right, y - bounds.top),
        Math.hypot(x - bounds.left, y - bounds.bottom),
        Math.hypot(x - bounds.right, y - bounds.bottom),
      ) + 140;
  };

  const frame = (now) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (dirty) measure();
    let busy = false;

    // The light follows the pointer a little behind it, and fades in and out as it nears the grid.
    const margin = s.spotlightRadius * 0.5;
    const near =
      pointer.inside &&
      bounds &&
      pointer.x > bounds.left - margin &&
      pointer.x < bounds.right + margin &&
      pointer.y > bounds.top - margin &&
      pointer.y < bounds.bottom + margin
        ? 1
        : 0;
    if (!light.ready && near) {
      light.x = pointer.x;
      light.y = pointer.y;
      light.ready = true;
    }
    const follow = 1 - Math.exp(-dt / 0.05);
    light.x += (pointer.x - light.x) * follow;
    light.y += (pointer.y - light.y) * follow;
    const fade = 1 - Math.exp(-dt / (near > light.near ? 0.12 : 0.4));
    light.near += (near - light.near) * fade;
    if (Math.abs(near - light.near) < 0.002) light.near = near;
    else busy = true;
    if (Math.abs(pointer.x - light.x) + Math.abs(pointer.y - light.y) > 0.3) busy = true;

    let waveRadius = 0;
    let waveAlpha = 0;
    if (wave.t >= 0) {
      wave.t += dt;
      const progress = Math.min(1, wave.t / wave.duration);
      waveRadius = wave.reach * (1 - Math.pow(1 - progress, 2.2));
      waveAlpha = Math.pow(1 - progress, 1.3);
      if (progress >= 1) {
        wave.t = -1;
        waveAlpha = 0;
      } else busy = true;
    }

    cards.forEach((card, index) => {
      const rect = rects[index];
      if (!rect) return;
      const state = states[index];
      const lx = light.x - rect.left;
      const ly = light.y - rect.top;
      const px = pointer.x - rect.left;
      const py = pointer.y - rect.top;
      const inside = pointer.inside && entered && px >= 0 && py >= 0 && px <= rect.width && py <= rect.height;

      if (inside !== state.active) {
        state.active = inside;
        if (inside) card.dataset.active = "";
        else delete card.dataset.active;
      }

      const hotTarget = inside && s.enableSpotlight ? 1 : 0;
      state.hot += (hotTarget - state.hot) * (1 - Math.exp(-dt / (hotTarget > state.hot ? 0.14 : 0.32)));
      if (Math.abs(hotTarget - state.hot) < 0.002) state.hot = hotTarget;
      else busy = true;

      // Tilt and magnetism are springs, so they overshoot a hair and settle.
      const u = clamp(px / Math.max(1, rect.width), 0, 1) - 0.5;
      const v = clamp(py / Math.max(1, rect.height), 0, 1) - 0.5;
      const tilt = inside && s.enableTilt && motion;
      const magnet = inside && s.enableMagnetism && motion;
      const targets = [
        tilt ? -v * 2 * TILT : 0,
        tilt ? u * 2 * TILT : 0,
        magnet ? u * 2 * MAGNET : 0,
        magnet ? v * 2 * MAGNET : 0,
      ];
      const keys = [
        ["rx", "vrx"],
        ["ry", "vry"],
        ["tx", "vtx"],
        ["ty", "vty"],
      ];
      const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / steps;
      keys.forEach(([key, velocity], k) => {
        for (let step = 0; step < steps; step++) {
          state[velocity] += (170 * (targets[k] - state[key]) - 20 * state[velocity]) * h;
          state[key] += state[velocity] * h;
        }
        if (Math.abs(targets[k] - state[key]) < 0.002 && Math.abs(state[velocity]) < 0.01) {
          state[key] = targets[k];
          state[velocity] = 0;
        } else busy = true;
      });
      const pressTarget = pointer.down === index && s.clickEffect && motion ? 0.985 : 1;
      for (let step = 0; step < steps; step++) {
        state.vpress += (420 * (pressTarget - state.press) - 28 * state.vpress) * h;
        state.press += state.vpress * h;
      }
      if (Math.abs(pressTarget - state.press) < 0.0002 && Math.abs(state.vpress) < 0.001) {
        state.press = pressTarget;
        state.vpress = 0;
      } else busy = true;

      write(card, state, "--mb-x", `${lx.toFixed(1)}px`);
      write(card, state, "--mb-y", `${ly.toFixed(1)}px`);
      write(card, state, "--mb-near", (s.enableBorderGlow ? light.near : 0).toFixed(3));
      write(card, state, "--mb-hot", state.hot.toFixed(3));
      write(card, state, "--mb-rx", `${state.rx.toFixed(3)}deg`);
      write(card, state, "--mb-ry", `${state.ry.toFixed(3)}deg`);
      write(card, state, "--mb-tx", `${state.tx.toFixed(2)}px`);
      write(card, state, "--mb-ty", `${state.ty.toFixed(2)}px`);
      write(card, state, "--mb-press", state.press.toFixed(4));
      write(card, state, "--mb-wx", `${(wave.x - rect.left).toFixed(1)}px`);
      write(card, state, "--mb-wy", `${(wave.y - rect.top).toFixed(1)}px`);
      write(card, state, "--mb-wr", `${waveRadius.toFixed(1)}px`);
      write(card, state, "--mb-wa", waveAlpha.toFixed(3));
    });

    if (busy && visible) raf = requestAnimationFrame(frame);
  };

  const wake = () => {
    if (raf || !visible) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  const cardIndex = (target) => {
    const card = target instanceof Element ? target.closest(".magic-bento__card") : null;
    return card ? cards.indexOf(card) : -1;
  };

  const onPointerMove = (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = true;
    wake();
  };
  const onPointerOut = (event) => {
    if (event.relatedTarget) return;
    pointer.inside = false;
    pointer.down = -1;
    wake();
  };
  const onPointerDown = (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = true;
    pointer.down = cardIndex(event.target);
    wake();
  };
  const release = () => {
    if (pointer.down < 0) return;
    pointer.down = -1;
    wake();
  };
  const onClick = (event) => {
    if (cardIndex(event.target) < 0 || !s.clickEffect) return;
    if (dirty) measure();
    startWave(event.clientX, event.clientY, 1.1);
    wake();
  };
  const onScroll = () => {
    dirty = true;
    wake();
  };

  const resizeObserver = new ResizeObserver(() => {
    dirty = true;
    wake();
  });
  resizeObserver.observe(root);

  // The cells arrive one after another, then a ripple of light crosses the grid once.
  const enter = () => {
    entered = true;
    let order = 0;
    for (const cell of cells) {
      cell.style.setProperty("--mb-delay", `${order++ * STAGGER}ms`);
      cell.dataset.state = "in";
    }
    if (dirty) measure();
    introTimer = setTimeout(() => {
      if (bounds) startWave(bounds.left, bounds.top, 1.7);
      wake();
    }, 260);
    settleTimer = setTimeout(
      () => {
        for (const cell of cells) cell.style.setProperty("--mb-delay", "0ms");
      },
      order * STAGGER + 2600,
    );
    wake();
  };

  let gate = null;
  if (playIntro) {
    gate = new IntersectionObserver(
      (entries, observer) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        enter();
      },
      { threshold: 0.15 },
    );
    gate.observe(root);
  } else {
    for (const cell of cells) {
      cell.style.setProperty("--mb-delay", "0ms");
      cell.dataset.state = "in";
    }
  }

  const visibility = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting);
    if (visible) {
      dirty = true;
      wake();
    }
  });
  visibility.observe(root);

  addEventListener("pointermove", onPointerMove, { passive: true });
  addEventListener("pointerdown", onPointerDown, { passive: true });
  addEventListener("pointerup", release, { passive: true });
  addEventListener("pointercancel", release, { passive: true });
  addEventListener("scroll", onScroll, { passive: true, capture: true });
  addEventListener("resize", onScroll, { passive: true });
  document.addEventListener("pointerout", onPointerOut);
  root.addEventListener("click", onClick);

  return {
    destroy() {
      cancelAnimationFrame(raf);
      clearTimeout(settleTimer);
      clearTimeout(introTimer);
      gate?.disconnect();
      visibility.disconnect();
      resizeObserver.disconnect();
      removeEventListener("pointermove", onPointerMove);
      removeEventListener("pointerdown", onPointerDown);
      removeEventListener("pointerup", release);
      removeEventListener("pointercancel", release);
      removeEventListener("scroll", onScroll, { capture: true });
      removeEventListener("resize", onScroll);
      document.removeEventListener("pointerout", onPointerOut);
      root.removeEventListener("click", onClick);
    },
  };
}
