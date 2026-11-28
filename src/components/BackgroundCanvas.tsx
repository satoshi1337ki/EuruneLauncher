import { useEffect, useRef } from "react";

type Item = {
  bx: number;
  by: number;
  vx: number;
  vy: number;
  size: number;
  kind: number;
  phase: number;
  amp: number;
  floatSpeed: number;
  spin: number;
};

const ICONS = [
  "/icons/diamond.png",
  "/icons/golden_apple.png",
  "/icons/netherite_sword.png",
  "/icons/netherite_chestplate.png",
  "/icons/ender_pearl.png",
  "/icons/grass.png",
  "/icons/amethyst_shard.png",
  "/icons/echo_shard.png",
  "/icons/nether_star.png",
  "/icons/ender_eye.png",
  "/icons/blaze_powder.png",
  "/icons/redstone.png",
  "/icons/lapis_lazuli.png",
  "/icons/netherite_ingot.png",
  "/icons/coal.png",
  "/icons/gunpowder.png",
  "/icons/quartz.png",
  "/icons/emerald.png"
];

const KINDS = ICONS.length;

export function BackgroundCanvas() {
  const blurRef = useRef<HTMLCanvasElement | null>(null);
  const sharpRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const blurCanvas = blurRef.current;
    const sharpCanvas = sharpRef.current;
    if (!blurCanvas || !sharpCanvas) return;

    const blurCtx = blurCanvas.getContext("2d");
    const sharpCtx = sharpCanvas.getContext("2d");
    if (!blurCtx || !sharpCtx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;

    const images = ICONS.map((src) => {
      const image = new Image();
      image.src = src;
      return image;
    });

    const items: Item[] = [];
    let dragIndex = -1;
    let pointerX = width / 2;
    let pointerY = height * 0.4;
    let dragDX = 0;
    let dragDY = 0;
    let lastSample = 0;
    let clock = 0;
    let prevTime = performance.now();

    const spawn = () => {
      items.length = 0;
      const count = Math.max(10, Math.min(24, Math.round((width * height) / 170000)));
      for (let index = 0; index < count; index += 1) {
        items.push({
          bx: 90 + Math.random() * Math.max(1, width - 180),
          by: 90 + Math.random() * Math.max(1, height - 180),
          vx: 0,
          vy: 0,
          size: 18 + Math.random() * 8,
          kind: Math.floor(Math.random() * KINDS),
          phase: Math.random() * Math.PI * 2,
          amp: 8 + Math.random() * 8,
          floatSpeed: 0.00025 + Math.random() * 0.00025,
          spin: (Math.random() - 0.5) * 0.0002
        });
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const canvas of [blurCanvas, sharpCanvas]) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
      blurCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sharpCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      spawn();
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as Element | null;
      if (target && target.closest("button, a, input, select, textarea, label")) return;

      pointerX = event.clientX;
      pointerY = event.clientY;

      let best = -1;
      let bestDist = Infinity;
      items.forEach((item, index) => {
        const x = item.bx + Math.sin(clock * item.floatSpeed + item.phase) * item.amp;
        const y = item.by + Math.cos(clock * item.floatSpeed * 0.8 + item.phase) * item.amp * 0.6;
        const distance = Math.hypot(x - pointerX, y - pointerY);
        if (distance < item.size * 1.1 && distance < bestDist) {
          best = index;
          bestDist = distance;
        }
      });

      if (best >= 0) {
        dragIndex = best;
        const item = items[best];
        item.bx += Math.sin(clock * item.floatSpeed + item.phase) * item.amp;
        item.by += Math.cos(clock * item.floatSpeed * 0.8 + item.phase) * item.amp * 0.6;
        dragDX = pointerX - item.bx;
        dragDY = pointerY - item.by;
        item.vx = 0;
        item.vy = 0;
        lastSample = event.timeStamp;
      }
    };

    const onMove = (event: PointerEvent) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      document.documentElement.style.setProperty("--mx", `${pointerX}px`);
      document.documentElement.style.setProperty("--my", `${pointerY}px`);
      document.documentElement.classList.remove("cursor-away");
      if (dragIndex < 0) return;

      const item = items[dragIndex];
      if (!item) return;
      const nextX = pointerX - dragDX;
      const nextY = pointerY - dragDY;
      const elapsed = Math.max(1, event.timeStamp - lastSample);
      lastSample = event.timeStamp;
      const vx = (nextX - item.bx) / elapsed;
      const vy = (nextY - item.by) / elapsed;
      item.vx = Math.max(-3.2, Math.min(3.2, vx));
      item.vy = Math.max(-3.2, Math.min(3.2, vy));
      item.bx = nextX;
      item.by = nextY;
    };

    const onUp = () => {
      dragIndex = -1;
    };

    const render = (ctx: CanvasRenderingContext2D) => {
      ctx.clearRect(0, 0, width, height);
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        const image = images[item.kind % KINDS];
        if (!image || !image.complete || image.naturalWidth === 0) continue;

        const floating = index !== dragIndex;
        const x =
          item.bx + (floating ? Math.sin(clock * item.floatSpeed + item.phase) * item.amp : 0);
        const y =
          item.by +
          (floating
            ? Math.cos(clock * item.floatSpeed * 0.8 + item.phase) * item.amp * 0.6
            : 0);
        const rot = clock * item.spin + item.phase;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.92;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image, -item.size / 2, -item.size / 2, item.size, item.size);
        ctx.restore();
      }
    };

    const glide = (dt: number) => {
      for (let index = 0; index < items.length; index += 1) {
        if (index === dragIndex) continue;
        const item = items[index];
        if (item.vx === 0 && item.vy === 0) continue;

        item.bx += item.vx * dt;
        item.by += item.vy * dt;

        const friction = Math.pow(0.9988, dt);
        item.vx *= friction;
        item.vy *= friction;

        const pad = item.size * 0.6;
        if (item.bx < pad) {
          item.bx = pad;
          item.vx = Math.abs(item.vx) * 0.55;
        } else if (item.bx > width - pad) {
          item.bx = width - pad;
          item.vx = -Math.abs(item.vx) * 0.55;
        }
        if (item.by < pad) {
          item.by = pad;
          item.vy = Math.abs(item.vy) * 0.55;
        } else if (item.by > height - pad) {
          item.by = height - pad;
          item.vy = -Math.abs(item.vy) * 0.55;
        }

        if (Math.abs(item.vx) < 0.006) item.vx = 0;
        if (Math.abs(item.vy) < 0.006) item.vy = 0;
      }
    };

    const draw = (time: number) => {
      const dt = Math.min(32, Math.max(1, time - prevTime));
      prevTime = time;
      clock += dt;
      glide(dt);

      blurCtx.filter = "brightness(1.6) saturate(1.25)";
      render(blurCtx);
      blurCtx.filter = "none";
      render(sharpCtx);

      if (!reduce) {
        raf = requestAnimationFrame(draw);
      }
    };

    resize();
    document.documentElement.style.setProperty("--mx", `${width / 2}px`);
    document.documentElement.style.setProperty("--my", `${height * 0.4}px`);
    window.addEventListener("resize", resize);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    const onAway = () => document.documentElement.classList.add("cursor-away");
    const onBack = () => document.documentElement.classList.remove("cursor-away");

    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("pointerleave", onAway);
    window.addEventListener("blur", onAway);
    document.addEventListener("pointerenter", onBack);
    window.addEventListener("focus", onBack);

    if (reduce) {
      draw(performance.now());
    } else {
      raf = requestAnimationFrame(draw);
    }

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.removeEventListener("pointerleave", onAway);
      window.removeEventListener("blur", onAway);
      document.removeEventListener("pointerenter", onBack);
      window.removeEventListener("focus", onBack);
    };
  }, []);

  return (
    <>
      <canvas ref={blurRef} className="bg-canvas bg-canvas-blur" aria-hidden="true" />
      <canvas ref={sharpRef} className="bg-canvas bg-canvas-sharp" aria-hidden="true" />
    </>
  );
}
