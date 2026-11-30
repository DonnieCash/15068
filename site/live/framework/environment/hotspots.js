// PART 1 of 5 (environment): the pins for the pages of the business's site.
// A page (apply, warranty, hours, contact...) is something you can tap in the space: a round pin with a
// small picture, floating by the door, the window or the sign it belongs to. Walk close and its name
// appears under it. environment.json says where each pin goes; business.json says what each page says.
import * as THREE from '../lib/three.js';

const RAD = Math.PI / 180;
const FWD = new THREE.Vector3(), TMP = new THREE.Vector3();   // scratch vectors, so a frame allocates nothing
const EDGE = [-1e5, -1e5, 1e5, 0];                              // everything above the top edge of the view

// ---- the little pictures, drawn by code (white lines on a dark disc)
function glyph(g, icon, cx, cy) {
  g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  switch (icon) {
    case 'doc':
      g.roundRect ? g.roundRect(cx - 24, cy - 32, 48, 64, 6) : g.rect(cx - 24, cy - 32, 48, 64);
      g.moveTo(cx - 12, cy - 12); g.lineTo(cx + 12, cy - 12); g.moveTo(cx - 12, cy + 2); g.lineTo(cx + 12, cy + 2); g.moveTo(cx - 12, cy + 16); g.lineTo(cx + 4, cy + 16);
      break;
    case 'shield':
      g.moveTo(cx, cy - 36); g.lineTo(cx + 30, cy - 24); g.lineTo(cx + 30, cy + 2); g.quadraticCurveTo(cx + 30, cy + 26, cx, cy + 38);
      g.quadraticCurveTo(cx - 30, cy + 26, cx - 30, cy + 2); g.lineTo(cx - 30, cy - 24); g.closePath();
      g.moveTo(cx - 12, cy + 2); g.lineTo(cx - 3, cy + 12); g.lineTo(cx + 14, cy - 10);
      break;
    case 'phone':
      g.roundRect ? g.roundRect(cx - 20, cy - 34, 40, 68, 8) : g.rect(cx - 20, cy - 34, 40, 68);
      g.moveTo(cx - 6, cy + 24); g.lineTo(cx + 6, cy + 24);
      break;
    case 'clock':
      g.arc(cx, cy, 34, 0, Math.PI * 2); g.moveTo(cx, cy - 18); g.lineTo(cx, cy); g.lineTo(cx + 14, cy + 9);
      break;
    case 'search':
      g.arc(cx - 6, cy - 6, 22, 0, Math.PI * 2); g.moveTo(cx + 10, cy + 10); g.lineTo(cx + 32, cy + 32);
      break;
    case 'card':
      g.roundRect ? g.roundRect(cx - 36, cy - 24, 72, 48, 8) : g.rect(cx - 36, cy - 24, 72, 48);
      g.moveTo(cx - 36, cy - 8); g.lineTo(cx + 36, cy - 8); g.moveTo(cx - 24, cy + 10); g.lineTo(cx - 6, cy + 10);
      break;
    case 'pin':
      g.arc(cx, cy - 8, 22, Math.PI * 0.85, Math.PI * 0.15, false); g.lineTo(cx, cy + 40); g.closePath(); g.moveTo(cx + 8, cy - 8); g.arc(cx, cy - 8, 8, 0, Math.PI * 2);
      break;
    case 'car':
      g.moveTo(cx - 38, cy + 12); g.lineTo(cx - 34, cy - 4); g.lineTo(cx - 18, cy - 8); g.lineTo(cx - 8, cy - 24); g.lineTo(cx + 18, cy - 24); g.lineTo(cx + 28, cy - 8); g.lineTo(cx + 38, cy - 2); g.lineTo(cx + 38, cy + 12); g.closePath();
      g.moveTo(cx - 14, cy + 20); g.arc(cx - 22, cy + 20, 8, 0, Math.PI * 2); g.moveTo(cx + 38, cy + 20); g.arc(cx + 30, cy + 20, 8, 0, Math.PI * 2);
      break;
    case 'dollar':
      g.arc(cx, cy, 36, 0, Math.PI * 2);
      g.moveTo(cx + 14, cy - 14); g.bezierCurveTo(cx + 12, cy - 26, cx - 18, cy - 26, cx - 14, cy - 8);
      g.bezierCurveTo(cx - 10, cy + 6, cx + 14, cy + 2, cx + 14, cy + 15); g.bezierCurveTo(cx + 14, cy + 28, cx - 12, cy + 28, cx - 14, cy + 14);
      g.moveTo(cx, cy - 30); g.lineTo(cx, cy - 22); g.moveTo(cx, cy + 22); g.lineTo(cx, cy + 30);
      break;
    default: // info
      g.moveTo(cx, cy - 8); g.lineTo(cx, cy + 30); g.moveTo(cx + 0.1, cy - 30); g.lineTo(cx, cy - 30);
  }
  g.stroke();
}

// One pin as a picture. The round part always; with a name, a pill ABOVE it (pins hang over a building's roofline, so a name above the pin
// stands in the sky, where a name under it would be laid over the sign it hangs above). When there is no room above (under the top bar of a
// phone, at the top edge of the view) the name goes UNDER the round part instead. Same size round part in all pictures and the pin is
// anchored on the round part's middle, so the pin does not jump when its name appears or changes side.
const W = 256, DISC_D = 176, H_NAMED = 330, H_PLAIN = 256, PILL_H = 78;
const UP = { DISC_Y: 218, PILL_TOP: 20, PILL_BOTTOM: 98 }, DOWN = { DISC_Y: 112, PILL_TOP: 232, PILL_BOTTOM: 310 };
// the shape of a pin's picture, for anything that has to know where its round part and its name lie on the screen (tests, support):
// UP and DOWN give the middle of the round part and the top and bottom of the name in a NAMED picture (a plain one is the round part alone,
// centred); the three flat names are the usual (UP) layout
export const PIN_SHAPE = { W, DISC_D, H_NAMED, UP, DOWN, DISC_Y: UP.DISC_Y, PILL_TOP: UP.PILL_TOP, PILL_BOTTOM: UP.PILL_BOTTOM };
function pinTexture(icon, label, accent, on, named, below) {
  const L = below ? DOWN : UP;
  const H = named ? H_NAMED : H_PLAIN, cy = named ? L.DISC_Y : H_PLAIN / 2;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = on ? accent : 'rgba(10,12,16,.94)'; g.strokeStyle = on ? '#ffffff' : accent;
  g.lineWidth = 11; g.beginPath(); g.arc(W / 2, cy, DISC_D / 2, 0, Math.PI * 2); g.fill(); g.stroke();
  g.strokeStyle = on ? '#10131a' : '#ffffff'; glyph(g, icon, W / 2, cy);
  if (named) {
    let name = String(label).slice(0, 24), size = 46;
    const maxW = W - 56, setFont = () => { g.font = '800 ' + size + 'px system-ui, "Segoe UI", Arial, sans-serif'; };
    setFont();
    while (size > 18 && g.measureText(name).width > maxW) { size -= 2; setFont(); }
    // a name that is still too wide at the smallest size is cut short with an ellipsis instead of running off the picture
    if (g.measureText(name).width > maxW) { let base = name; while (base.length > 2 && g.measureText(base + '…').width > maxW) base = base.slice(0, -1); name = base.trimEnd() + '…'; }
    const w = Math.min(W - 6, Math.ceil(g.measureText(name).width) + 44), x = (W - w) / 2, y = L.PILL_TOP, h = PILL_H;
    g.fillStyle = on ? accent : 'rgba(10,12,16,.94)'; g.strokeStyle = on ? '#ffffff' : 'rgba(255,255,255,.6)'; g.lineWidth = 5;
    g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, h / 2) : g.rect(x, y, w, h); g.fill(); g.stroke();
    g.fillStyle = on ? '#10131a' : '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, W / 2, y + h / 2 + 3);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function createHotspots({ hotspots, pages, accent }) {
  const group = new THREE.Group(), list = [], byPage = new Map(), pickables = [];
  const pageById = new Map(pages.map(p => [p.id, p]));
  let selected = null;
  for (const h of hotspots) {
    const page = pageById.get(h.page); if (!page || byPage.has(page.id)) continue;
    const label = h.label || page.title, icon = h.icon || page.icon;
    const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(h.x, h.y, h.z); sprite.renderOrder = 6; sprite.userData.hid = page.id;
    const d = {
      kind: 'page', pageId: page.id, label, sprite, labelled: null, on: null, below: false, tex: {},
      icon, accent,
      focus: new THREE.Vector3(h.x, h.y, h.z),
      stand: { heading: h.heading != null ? h.heading : 0, dist: h.dist || 0, width: h.width || 2.6, angles: [0, 14, -14, 28, -28, 45, -45, 70, -70] }
    };
    group.add(sprite); list.push(d); byPage.set(page.id, d); pickables.push(sprite);
  }
  // the picture for a pin in a given state, drawn the first time it is needed
  function textureFor(d, on, named, below) {
    const key = (on ? 'on' : 'off') + (named ? (below ? 'B' : 'A') : 'P');
    return d.tex[key] || (d.tex[key] = pinTexture(d.icon, d.label, d.accent, on, named, below));
  }
  function apply(d, on, named, below = false) {
    below = !!(named && below);                                             // a pin with no name has no side to put it on
    if (d.on === on && d.labelled === named && d.below === below) return;
    d.on = on; d.labelled = named; d.below = below;
    d.sprite.material.map = textureFor(d, on, named, below);
    d.sprite.material.needsUpdate = true;
    d.sprite.center.set(0.5, named ? 1 - (below ? DOWN : UP).DISC_Y / H_NAMED : 0.5);
  }
  return {
    group, list, byPage, pickables,
    // Size, name and visibility of every pin for the camera now. The round part stays between about 46 and 70 pixels across:
    // smaller when far (so neighbours do not pile up), larger when near.
    // Names show on the open page's pin, on the pin nearest the middle of the view (when it is within about 11 degrees of it),
    // and on every pin that is close; in the overview, when zoomed in. So a first look at a whole front shows clean round pictures
    // and one name, not a row of names laid over the prices.
    //   cam: the camera. over: in the overview, the span of the view in metres; omit when walking.
    //   obstacles: [left, top, right, bottom] rectangles of the page that lie over the view (the top bar, the notice), in the view's own pixels:
    //   a pin that would sit under one fades out instead of showing through it.
    update(cam, viewH, over = null, viewW = 1000, obstacles = []) {
      const camPos = cam.position, fovDeg = cam.fov;
      const k = 2 * Math.tan(fovDeg * RAD / 2) / Math.max(1, viewH);       // metres per pixel at one metre of distance
      const unit = Math.max(1, Math.min(1.25, viewH / 760));                  // a little larger on tall screens
      const small = viewW < 520;                                              // a phone held upright: the whole place is a small picture, so the pins are smaller still
      let gaze = null;
      if (over == null) {
        cam.getWorldDirection(FWD);
        let best = 0.2;                                                       // radians
        for (const d of list) {
          TMP.copy(d.sprite.position).sub(camPos);
          const dist = TMP.length(); if (dist < 0.1) continue;
          const ang = Math.acos(Math.min(1, Math.max(-1, TMP.dot(FWD) / dist)));
          if (ang < best) { best = ang; gaze = d; }
        }
      }
      const bars = obstacles.concat([EDGE]);
      // how much of a rectangle shows through the page's own bars (and past the top edge): 1 = clear, 0 = gone (a quarter covered counts as gone)
      const clear = (x0, y0, x1, y1) => {
        const area = Math.max(1, (x1 - x0) * (y1 - y0)); let a = 1;
        for (const o of bars) {
          const ox = Math.max(0, Math.min(x1, o[2]) - Math.max(x0, o[0])), oy = Math.max(0, Math.min(y1, o[3]) - Math.max(y0, o[1]));
          a = Math.min(a, 1 - Math.min(1, (ox * oy) / area * 4));
        }
        return a;
      };
      for (const d of list) {
        // how far in front of the camera along its view axis (a sprite is sized by this depth, not by the straight distance), kept above 0.2 m
        const dist = Math.max(0.2, -TMP.copy(d.sprite.position).applyMatrix4(cam.matrixWorldInverse).z);
        const px = (over != null ? (small ? 32 : 38) : Math.max(46, Math.min(72, 560 / dist))) * (over != null && small ? 1 : unit);
        const sel = d.pageId === selected;
        const named = sel || (over != null ? over < 23 : (d.sprite.position.distanceTo(camPos) < 6.5 || d === gaze));
        TMP.copy(d.sprite.position).project(cam);
        const behind = TMP.z > 1;
        const cx = (TMP.x + 1) / 2 * viewW, cy = (1 - TMP.y) / 2 * viewH, r = px / 2;
        // the name stands above the round part (its box lies about 1.4 to 2.25 radii over the middle); when more than an eighth of that box would be under a bar
        // or past the top edge it goes under the round part, and comes back up only when the room above is entirely clear (so it does not flicker)
        let below = d.below;
        if (named && !behind) { const room = clear(cx - 1.3 * r, cy - 2.25 * r, cx + 1.3 * r, cy - 1.36 * r); if (below ? room > 0.99 : room < 0.5) below = !below; }
        apply(d, sel, named, below);
        const disc = px * dist * k * (W / DISC_D);                             // world width of the whole picture
        d.sprite.scale.set(disc, named ? disc * (H_NAMED / W) : disc, 1);
        // a pin more than a quarter under a piece of the page, or cut by the TOP edge of the view, fades out (the sides and the bottom are left
        // alone: a pin half out of the picture there is a normal part of a wide view, and the bottom is mostly covered by a panel on a phone)
        const alpha = behind ? 0 : clear(cx - r, cy - r, cx + r, cy + r);
        d.sprite.material.opacity = alpha; d.sprite.visible = alpha > 0.03;
      }
    },
    setSelected(id) { selected = id; for (const d of list) apply(d, d.pageId === id, !!d.labelled, d.below); }
  };
}
