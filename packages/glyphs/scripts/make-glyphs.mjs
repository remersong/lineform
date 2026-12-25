// Lucide's icons as plain SVG path data, for shells that can't render lucide-react (the iPhone hub draws app icons
// natively, ADR-030). Writes dist/glyphs.json: { "<name>": ["<d>", …] } in Lucide's 24×24 box, stroked at width 2.
// Circles, rects, lines, polylines and ellipses become paths, so a shell needs only a path parser.
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const dir = path.join(path.dirname(require.resolve("lucide-react/package.json")), "dist/esm/icons");
const n = (v) => Number(v ?? 0);

function toPath([tag, a]) {
  switch (tag) {
    case "path":
      return a.d;
    case "circle": {
      const [cx, cy, r] = [n(a.cx), n(a.cy), n(a.r)];
      return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    }
    case "ellipse": {
      const [cx, cy, rx, ry] = [n(a.cx), n(a.cy), n(a.rx), n(a.ry)];
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`;
    }
    case "rect": {
      const [x, y, w, h] = [n(a.x), n(a.y), n(a.width), n(a.height)];
      const r = Math.min(n(a.rx ?? a.ry), w / 2, h / 2);
      if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
    case "line":
      return `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`;
    case "polyline":
    case "polygon": {
      const pts = a.points.trim().split(/[\s,]+/).map(Number);
      let d = `M${pts[0]} ${pts[1]}`;
      for (let i = 2; i < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
      return tag === "polygon" ? d + "Z" : d;
    }
    default:
      throw new Error(`unsupported element ${tag}`);
  }
}

const glyphs = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith(".mjs")).sort()) {
  const { __iconData } = await import(pathToFileURL(path.join(dir, file)).href);
  if (!__iconData || glyphs[__iconData.name]) continue;
  glyphs[__iconData.name] = __iconData.node.map(toPath);
}
mkdirSync(path.join(import.meta.dirname, "../dist"), { recursive: true });
const json = JSON.stringify(glyphs);
writeFileSync(path.join(import.meta.dirname, "../dist/glyphs.json"), json);
console.log(`glyphs: ${Object.keys(glyphs).length} icons, ${(json.length / 1024).toFixed(0)} KB`);
