import { useEffect, useState } from "react";

const STEP = 100;

type Node = { left: number; top: number; lit: boolean };
type Cross = { left: number; top: number };
type Label = { left: number; top: number; text: string };

const seeded = (a: number, b: number) => {
  const value = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

const coord = (a: number, b: number) =>
  (seeded(a, b) * 9.8 - 4.9).toFixed(2).replace("-", "−");

export function Blueprint() {
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const update = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const nodes: Node[] = [];
  const crosses: Cross[] = [];
  const labels: Label[] = [];

  const cols = Math.max(2, Math.floor(size.w / STEP));
  const rows = Math.max(2, Math.floor(size.h / STEP));

  for (let i = 1; i < cols; i += 1) {
    for (let j = 1; j < rows; j += 1) {
      const seed = seeded(i, j);
      if (seed > 0.955) {
        crosses.push({ left: i * STEP, top: j * STEP });
      } else if (seed > 0.9) {
        nodes.push({ left: i * STEP, top: j * STEP, lit: seed > 0.94 });
      }
    }
  }

  for (let i = 1; i < cols; i += 1) {
    if (i % 3 === 0) labels.push({ left: i * STEP + 4, top: 10, text: coord(i, 1) });
  }

  for (let j = 1; j < rows; j += 1) {
    if (j % 3 === 0) labels.push({ left: 8, top: j * STEP + 6, text: coord(1, j) });
  }

  return (
    <div className="blueprint" aria-hidden="true">
      {crosses.map((cross, index) => (
        <span
          key={`cross-${index}`}
          className="bp-cross"
          style={{ left: cross.left, top: cross.top }}
        />
      ))}
      {nodes.map((node, index) => (
        <span
          key={`node-${index}`}
          className="bp-node"
          data-lit={node.lit ? "true" : undefined}
          style={{ left: node.left, top: node.top }}
        />
      ))}
      {labels.map((label, index) => (
        <span
          key={`label-${index}`}
          className="bp-label"
          style={{ left: label.left, top: label.top }}
        >
          {label.text}
        </span>
      ))}
    </div>
  );
}
