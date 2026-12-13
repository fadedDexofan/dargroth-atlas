// Each box is a local collider footprint in centimetres. Decorative details
// illustrate its category, not the texture or contents of the game asset.
const woods = new Set(['chest', 'box', 'safe', 'jewel', 'cabinet']);

export function paintInteriors(g, rows, zoom, filter, contains) {
  if (zoom < 3) return;
  for (const [kind, x, z, y, w, d, , angle] of rows) {
    const band = y < -160 ? 2 : y > 160 ? 3 : 1;
    if ((filter && filter !== band) || !contains(x / 100, z / 100, Math.max(w, d) * 0.01)) continue;
    g.save();
    g.translate(x / 100, z / 100);
    g.rotate((Math.PI * angle) / 180);
    g.scale(0.01, 0.01);
    const a = -w / 2,
      b = -d / 2;
    g.lineWidth = Math.max(2, 78 / zoom);
    g.fillStyle = '#160f0a59';
    g.fillRect(a + 9, b + 10, w, d);
    const bed = kind === 'bed',
      stone = kind === 'statue',
      chest = woods.has(kind);
    g.fillStyle = bed
      ? '#6d8982'
      : stone
        ? '#787e77'
        : chest
          ? '#b9662b'
          : kind === 'shelf'
            ? '#79513a'
            : '#a57d51';
    g.strokeStyle = '#493930';
    g.fillRect(a, b, w, d);
    g.strokeRect(a, b, w, d);
    if (zoom >= 7) {
      g.strokeStyle = '#ffeac484';
      g.lineWidth = Math.max(1.8, 55 / zoom);
      g.beginPath();
      g.moveTo(a + 4, -b - 4);
      g.lineTo(a + 4, b + 4);
      g.lineTo(-a - 4, b + 4);
      g.stroke();
      if (kind === 'crate') {
        g.strokeStyle = '#513625bd';
        g.beginPath();
        g.moveTo(a, b);
        g.lineTo(-a, -b);
        g.moveTo(-a, b);
        g.lineTo(a, -b);
        g.stroke();
      } else if (chest) {
        g.fillStyle = '#523a27';
        for (const j of [-0.29, 0.29]) g.fillRect(a, j * d - 4, w, 8);
        g.fillStyle = '#ffe397';
        g.fillRect(a, -7, w * 0.25, 14);
      } else if (bed) {
        g.fillStyle = '#efe3c9';
        g.fillRect(a + 6, b + 8, w - 12, d * 0.24);
      } else if (kind === 'table' || kind === 'shelf') {
        g.fillStyle = '#67462a91';
        for (let n = 1; n < 4; n++) g.fillRect(a + (n * w) / 4, b, 3, d);
      }
    }

    g.restore();
  }
}

// Shared by the 2D plan and the projected view. Numbered route targets
// reserve space first. Group coincident objects instead of dropping them.
export function layoutPoints(
  rows,
  project,
  width,
  height,
  reserved = [],
  zoom = 0,
  blocked = () => false,
) {
  const bins = [];
  for (const row of rows) {
    const [x, y] = project(row[1], row[2], row[3]);
    if (x < 0 || x > width || y < 0 || y > height) continue;
    const near = bins.find((b) => Math.hypot(b.x - x, b.y - y) < 25);
    if (near) {
      near.rows.push(row);
      continue;
    }

    // Keep the body of a container visible at room scale.
    const offset = row[0] === 7 && zoom >= 12 ? Math.min(44, 18 + zoom * 0.55) : 0;
    let u = x,
      v = y - offset;
    for (let i = 0; i < 32; i++) {
      if (
        !blocked(u, v) &&
        u >= 12 &&
        v >= 12 &&
        u < width - 12 &&
        v < height - 12 &&
        !reserved.some(([p, q]) => Math.hypot(p - u, q - v) < 30) &&
        !bins.some((b) => Math.hypot(b.u - u, b.v - v) < 27)
      )
        break;
      const r = Math.max(30, offset) + Math.floor(i / 10) * 16;
      u = x + r * Math.cos(i * 2.4);
      v = y + r * Math.sin(i * 2.4);
    }

    if (blocked(u, v) || u < 12 || v < 12 || u > width - 12 || v > height - 12) continue;
    const conflict = bins.find((b) => Math.hypot(b.u - u, b.v - v) < 24);
    if (conflict) {
      conflict.rows.push(row);
      continue;
    }

    bins.push({ x, y, u, v, rows: [row] });
  }

  return bins;
}

const glyphs = {
  chest: 'M-7 -2Q-7 -6 -3 -6H3Q7 -6 7 -2V5H-7ZM-7 -1H7M-1 -1V1H1V-1',
  box: 'M-6 -5H6V6H-6ZM-6 -5L6 6M6 -5L-6 6',
  Book: 'M0 -4Q-4 -7 -7 -5V5Q-4 3 0 6Q4 3 7 5V-5Q4 -7 0 -4V6',
  Bottle: 'M-2 -7H2M-1.5 -7V-3C-10 3 -3 7 0 6C3 7 10 3 1.5 -3V-7M-4 1H4',
  Bandage: 'M-2 -6H2V-2H6V2H2V6H-2V2H-6V-2H-2Z',
  Shield: 'M-6 -4L0 -7L6 -4V0Q5 5 0 7Q-5 5 -6 0Z',
  Coin: 'M-6 0A6 6 0 1 0 6 0A6 6 0 1 0 -6 0M-1 -1H1V1H-1Z',
  item: 'M0 -7L5 -1L0 7L-5 -1ZM-5 -1H5',
};
const icons = new Map();

export function paintPoints(g, bins, groups) {
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const { x, y, u, v } of bins) {
    if (x === u && y === v) continue;
    if (bins.some((b) => Math.hypot(x - b.u, y - b.v) < 12)) continue;
    g.strokeStyle = '#152326de';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.stroke();
    g.strokeStyle = '#e9d09c';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = '#182729';
    g.beginPath();
    g.arc(x, y, 2.2, 0, 7);
    g.fill();
  }

  for (const { u, v, rows } of bins) {
    const [j, , , , , possible, , kind, name] = rows[0];
    const [, color, symbol] = groups[j],
      multi = rows.length > 1;
    g.save();
    g.translate(u, v);
    g.fillStyle = '#0d1a20';
    g.strokeStyle = color;
    g.beginPath();
    g.arc(0, 0, multi ? 12 : 10.5, 0, 7);
    g.fill();
    if (possible) g.setLineDash([3, 2]);
    g.lineWidth = 1.7;
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = color;
    if (multi) {
      g.font = 'bold 12px system-ui';
      g.fillText(rows.length, 0, 0.5);
      g.beginPath();
      g.arc(8, -9, 3.7, 0, 7);
      g.fill();
    } else if (j === 7 || j === 15 || (j === 11 && kind === 'Note')) {
      const id = j === 7 ? (/chest/i.test(name) ? 'chest' : 'box') : kind === 'Note' ? 'Book' : kind;
      if (!icons.has(id)) icons.set(id, new Path2D(glyphs[id] || glyphs.item));
      g.lineWidth = 1.5;
      g.stroke(icons.get(id));
    } else {
      g.font = 'bold 13px system-ui';
      g.fillText(symbol, 0, 0.5);
    }

    g.restore();
  }

  g.restore();
}
