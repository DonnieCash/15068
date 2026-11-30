// PART 3 of 5 (interaction): the little round map in the corner of the 3D view.
// It shows the walkable ground and what is on it from above, turned so that what you are looking at is up: cars as white dots, the pins that open
// the business's pages as coloured dots (one at the rim means "that way"), you in the middle with a cone for where you are looking.
// It is drawn on a small canvas from the walk grid, so it works for every kind of space, and it only draws when you move.
const RAD = Math.PI / 180;

export function createRadar({ nav, accent = '#3fcf4e', radius = 22 }) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), R = 56;                       // css pixels
  const el = document.createElement('canvas');
  el.className = 'nks-radar'; el.width = el.height = Math.round(R * 2 * dpr); el.setAttribute('aria-hidden', 'true');
  const g = el.getContext('2d');
  // the ground, once: one pixel per grid cell (walkable lighter, blocked darker)
  const base = document.createElement('canvas'); base.width = nav.nx; base.height = nav.nz;
  { const b = base.getContext('2d'), im = b.createImageData(nav.nx, nav.nz);
    for (let i = 0; i < nav.state.length; i++) {
      const s = nav.state[i], o = i * 4;
      if (s === 1) { im.data[o] = 72; im.data[o + 1] = 80; im.data[o + 2] = 94; im.data[o + 3] = 255; }
      else if (s === 2) { im.data[o] = 18; im.data[o + 1] = 20; im.data[o + 2] = 26; im.data[o + 3] = 255; }
    }
    b.putImageData(im, 0, 0); }
  let blips = [], lastKey = '', selected = null;
  const s = R / radius;                                                               // pixels per metre

  function setBlips(list) { blips = list; lastKey = ''; }

  // x, z: where you stand; yaw: the way you face (radians; 0 faces -z)
  function update(x, z, yaw) {
    const key = [x.toFixed(2), z.toFixed(2), yaw.toFixed(3), selected].join('|'); if (key === lastKey) return; lastKey = key;
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, R * 2, R * 2);
    g.save(); g.beginPath(); g.arc(R, R, R - 1.5, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(8,10,14,.82)'; g.fillRect(0, 0, R * 2, R * 2);
    // the ground, turned and scaled (world x, z -> radar x, y)
    g.setTransform(dpr * s * cs, -dpr * s * sn, dpr * s * sn, dpr * s * cs, dpr * (R - s * (x * cs + z * sn)), dpr * (R - s * (-x * sn + z * cs)));
    g.imageSmoothingEnabled = false; g.globalAlpha = 0.95;
    g.drawImage(base, nav.x0, nav.z0, nav.nx * nav.cell, nav.nz * nav.cell);
    g.globalAlpha = 1; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // what you are looking at: a cone
    const cone = g.createRadialGradient(R, R, 2, R, R, R * 0.9); cone.addColorStop(0, 'rgba(255,255,255,.32)'); cone.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cone; g.beginPath(); g.moveTo(R, R); g.arc(R, R, R * 0.9, -Math.PI / 2 - 32 * RAD, -Math.PI / 2 + 32 * RAD); g.closePath(); g.fill();
    // blips
    for (const b of blips) {
      const dx = b.x - x, dz = b.z - z, f = dx * sn - dz * cs, r = dx * cs + dz * sn;     // forward and right of you
      let px = r * s, py = -f * s, d = Math.hypot(px, py), edge = false;
      if (d > R - 7) { px *= (R - 7) / d; py *= (R - 7) / d; edge = true; }
      const cx = R + px, cy = R + py;
      g.beginPath(); g.arc(cx, cy, b.kind === 'pin' ? (edge ? 3 : 3.8) : (edge ? 2 : 3.2), 0, Math.PI * 2);
      g.fillStyle = b.kind === 'pin' ? accent : '#f3f4f6'; g.fill();
      g.lineWidth = 1.4; g.strokeStyle = b.id === selected ? accent : 'rgba(0,0,0,.65)'; g.stroke();
      if (b.id === selected) { g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.lineWidth = 1.6; g.strokeStyle = accent; g.stroke(); }
    }
    // you
    g.beginPath(); g.moveTo(R, R - 6); g.lineTo(R + 4.6, R + 4.6); g.lineTo(R, R + 2); g.lineTo(R - 4.6, R + 4.6); g.closePath();
    g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.7)'; g.stroke();
    g.restore();
    // the rim, and north
    g.lineWidth = 2.4; g.strokeStyle = 'rgba(255,255,255,.78)'; g.beginPath(); g.arc(R, R, R - 1.4, 0, Math.PI * 2); g.stroke();
    const nx = R - Math.sin(yaw) * (R - 10), ny = R - Math.cos(yaw) * (R - 10);          // north is -z
    g.font = '800 10px system-ui, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ff6a5a'; g.fillText('N', nx, ny);
  }

  return { el, update, setBlips, setSelected(id) { selected = id; lastKey = ''; } };
}
