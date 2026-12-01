import React, { useEffect, useRef } from 'react';
import './ChristmasSnow.css';

const random = (min: number, max: number) => min + Math.random() * (max - min);
const layers = [
  { count: 18, size: [2, 5], opacity: .34, speedScale: .72, crystal: false },
  { count: 11, size: [11, 19], opacity: .52, speedScale: .87, crystal: true },
  { count: 6, size: [16, 25], opacity: .68, speedScale: 1, crystal: true },
];

function crystalPath() {
  const length = random(8.7, 10.9);
  const forks = [random(5.8, 7.3)];
  if (Math.random() < .7) forks.push(random(2.7, 4.5));
  const spread = random(1.3, 2.8);
  const reach = random(1.4, 2.8);

  // Repeat the same randomized pattern around six arms of each crystal.
  return Array.from({ length: 6 }, (_, arm) => {
    const cos = Math.cos(arm * Math.PI / 3);
    const sin = Math.sin(arm * Math.PI / 3);
    const point = (x: number, y: number) => `${(12 + x * cos - y * sin).toFixed(2)},${(12 + x * sin + y * cos).toFixed(2)}`;
    return `M12,12L${point(0, -length)}` + forks.map(radius =>
      `M${point(-spread, -radius - reach)}L${point(0, -radius)}L${point(spread, -radius - reach)}`
    ).join('');
  }).join('');
}

function createFlake(layer: typeof layers[number], x: number, y: number) {
  return {
    x, y, layer, size: random(layer.size[0], layer.size[1]),
    path: layer.crystal ? new Path2D(crystalPath()) : null,
    speed: layer.speedScale * random(.94, 1.07),
    drift: random(-.035, .035),
    phase: random(0, Math.PI * 2),
    frequency: random(1.3, 2.1),
    wobble: layer.crystal ? random(9, 20) : random(3, 7),
    rotation: random(0, Math.PI * 2),
    spin: random(-.19, .19),
  };
}

export default function ChristmasSnow() {
  const snow = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = snow.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const ctx = context;
    const desktop = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = document.documentElement.clientWidth;
    let height = window.innerHeight;
    const flakes = layers.flatMap(layer => Array.from({ length: layer.count }, () =>
      createFlake(layer, random(0, width), random(0, height))
    ));
    let giant: ReturnType<typeof createFlake> | null = null;
    const spawnGiant = () => {
      const size = Math.min(width, height) * .5;
      giant = {
        ...createFlake(layers[2], width * random(.32, .68), -size / 2),
        size,
      };
    };

    const resize = () => {
      const nextWidth = document.documentElement.clientWidth;
      const nextHeight = window.innerHeight;
      flakes.forEach(flake => {
        flake.x *= nextWidth / width;
        flake.y *= nextHeight / height;
      });
      width = nextWidth;
      height = nextHeight;
      const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4_000_000 / (width * height)));
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      ctx.setTransform(density, 0, 0, density, 0, 0);
      ctx.fillStyle = ctx.strokeStyle = '#effffd';
      ctx.lineWidth = 1.35;
      ctx.lineCap = ctx.lineJoin = 'round';
      if (giant) giant.size = Math.min(width, height) * .5;
    };

    const draw = (flake: ReturnType<typeof createFlake>, opacity: number, x = flake.x, tilt = 0) => {
      ctx.globalAlpha = opacity;
      if (flake.path) {
        ctx.save();
        ctx.translate(x, flake.y);
        ctx.rotate(flake.rotation + tilt);
        ctx.scale(flake.size / 24, flake.size / 24);
        ctx.translate(-12, -12);
        ctx.stroke(flake.path);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(x, flake.y, flake.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    let frame = 0;
    let previousFrame = 0;
    const restingDepth = .37;
    let depth = restingDepth;
    let depthTarget = depth;
    let sideways = 0;
    let sidewaysTarget = 0;
    let pointerInside = false;
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !desktop.matches || reducedMotion.matches) return;
      pointerInside = true;
      sidewaysTarget = Math.max(-1, Math.min(1, 2 * event.clientX / width - 1));
      depthTarget = Math.max(0, Math.min(1, event.clientY / height));
    };
    const reset = () => {
      pointerInside = false;
      sidewaysTarget = 0;
      depthTarget = restingDepth;
    };

    const animate = (now: number) => {
      const dt = previousFrame ? Math.min((now - previousFrame) / 1000, .05) : 0;
      previousFrame = now;
      ctx.clearRect(0, 0, width, height);

      const ease = 1 - Math.exp(-dt * 3.4);
      sideways += (sidewaysTarget - sideways) * ease;
      depth += (depthTarget - depth) * ease;
      const speed = height * (.11 + .125 * depth);

      if (giant) {
        giant.y += Math.max(75, speed * .72) * dt;
        giant.rotation += .15 * dt;
        draw(giant, .16);
        if (giant.y > height + giant.size / 2) giant = null;
      }

      flakes.forEach((flake, i) => {
        if (width <= 760 && i % 2) return;
        flake.phase += flake.frequency * dt;
        const rocking = Math.cos(flake.phase);
        const vy = speed * flake.speed * (1 + rocking * .06);
        flake.x += vy * (sideways * .43 + flake.drift) * dt;
        flake.y += vy * dt;
        flake.rotation += flake.spin * dt;
        const radius = flake.size / 2;
        if (flake.y > height + radius) {
          const next = createFlake(flake.layer, random(0, width), 0);
          next.y = -next.size / 2;
          flakes[i] = next;
          if (pointerInside && !giant && Math.random() < .005) spawnGiant();
          return;
        }

        const sway = Math.sin(flake.phase) * flake.wobble;
        const center = flake.x + sway;
        if (center < 0) flake.x += width;
        else if (center >= width) flake.x -= width;
        const x = flake.x + sway;
        const tilt = rocking * .24;
        draw(flake, flake.layer.opacity, x, tilt);
        // Paint the clipped tip on the other edge so a crossing never loses a flake.
        if (x < radius) draw(flake, flake.layer.opacity, x + width, tilt);
        else if (x > width - radius) draw(flake, flake.layer.opacity, x - width, tilt);
      });
      frame = window.requestAnimationFrame(animate);
    };

    const syncMotion = () => {
      window.cancelAnimationFrame(frame);
      previousFrame = 0;
      if (reducedMotion.matches) {
        reset();
        giant = null;
        ctx.clearRect(0, 0, width, height);
      } else {
        frame = window.requestAnimationFrame(animate);
      }
    };
    resize();
    syncMotion();
    desktop.addEventListener('change', reset);
    reducedMotion.addEventListener('change', syncMotion);
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('blur', reset);
    document.documentElement.addEventListener('pointerleave', reset);
    return () => {
      window.cancelAnimationFrame(frame);
      desktop.removeEventListener('change', reset);
      reducedMotion.removeEventListener('change', syncMotion);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('blur', reset);
      document.documentElement.removeEventListener('pointerleave', reset);
    };
  }, []);

  return <canvas ref={snow} className="christmas-snow" aria-hidden="true" />;
}
