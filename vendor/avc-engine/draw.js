// draw.js: what the picture looks like, as a list any renderer can trace.
//
// drawList(width, height) gives the background color, where the piece sits, and every vgraph as pixel steps
// (M move, L line, C curve, Z close) with its color. Max's [v8ui] traces them (max_host.js: paint). The studio
// draws with its own code (ui.js: draw), using the canvas's own paths and transforms; both use evaluate() for the look.

function appearance(g) {
  if (typeof evaluate === "function") {
    const r = evaluate(g);
    return { rgb: r.rgb, ...r.look };
  }
  return { rgb: baseRgb(g), ...editLook({ ...LOOK_REST, alpha: playing && !active.has(g) ? 0.45 : 1 }, g) };
}

function drawList(width, height) {
  const u = Math.min(width / piece.W, height / piece.H);                 // pixels per grid unit
  const ox = (width - piece.W * u) / 2, oy = (height - piece.H * u) / 2; // centered
  const shapes = [];
  for (const g of piece.vgraphs) {
    if (!isDrawn(g)) continue;
    const look = appearance(g);
    if (look.alpha <= 0.003 || settings.hidden.includes(g.c)) continue;
    const [h, s, l] = hsl(toHex(look.rgb));
    const rgb = rgbOfHsl(((h + look.hue) % 360 + 360) % 360, s, clamp(l + look.light, 0, 100));
    const rgba = [...rgb.map(v => v / 255), clamp(look.alpha, 0, 1)];
    const place = placer(g, look, u, ox, oy);
    for (const d of shapesOf(g)) {
      const steps = traceOf(d).map(([kind, ...points]) => [kind, ...points.map(place)]);
      shapes.push({ id: g.id, rgba, steps });
    }
  }
  return { background: rgbOf(settings.background), frame: [ox, oy, piece.W * u, piece.H * u], shapes };
}

// A point of the 1 × 1 box → pixels: onto the vgraph's box (or its four warped corners), then its look (stretched
// and sized about its middle, turned, lifted, moved), then into the picture.
function placer(g, look, u, ox, oy) {
  const cx = g.x + g.w / 2, cy = g.y + g.h / 2, turn = look.rotate * Math.PI / 180;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return ([s, t]) => {
    let x = g.x + s * g.w, y = g.y + t * g.h;
    if (g.quad) {                                   // warped: between its four corners
      const [p0, p1, p2, p3] = g.quad;
      x = (1 - s) * (1 - t) * p0[0] + s * (1 - t) * p1[0] + s * t * p2[0] + (1 - s) * t * p3[0];
      y = (1 - s) * (1 - t) * p0[1] + s * (1 - t) * p1[1] + s * t * p2[1] + (1 - s) * t * p3[1];
    }
    const dx = (x - cx) * look.stretch, dy = (y - cy) * look.size;
    return [ox + (cx + look.move + dx * cos - dy * sin) * u, oy + (cy - look.lift + dx * sin + dy * cos) * u];
  };
}

// which vgraph is at pixel x, y (the top one), or null: for clicking on the drawing
function vgraphAt(x, y, width, height) {
  const u = Math.min(width / piece.W, height / piece.H), ox = (width - piece.W * u) / 2, oy = (height - piece.H * u) / 2;
  const gx = (x - ox) / u, gy = (y - oy) / u;
  return [...piece.vgraphs].reverse().find(g => isDrawn(g) && gx >= g.x && gx <= g.x + g.w && gy >= g.y && gy <= g.y + g.h) || null;
}
