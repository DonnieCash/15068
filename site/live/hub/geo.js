// NK15068 hub: longitude and latitude to the map's own metres and back.
// The map's frame is local: x east, y north, in metres, counted from lon -79.762, lat 40.5675 on UTM zone 17N (EPSG:26917, NAD83; the same frame as the data in data/).
// Kruger's n-series, good to a millimetre inside the zone. Pure functions, no page needed.
const A = 6378137, F = 1 / 298.257223563, K0 = 0.9996, E0 = 500000, LON0 = -81 * Math.PI / 180, RAD = Math.PI / 180;
const n = F / (2 - F), n2 = n * n, n3 = n2 * n, n4 = n3 * n;
const AQ = A / (1 + n) * (1 + n2 / 4 + n4 / 64);
const ALPHA = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440, 61 * n3 / 240 - 103 * n4 / 140, 49561 * n4 / 161280];
const BETA = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360, n2 / 48 + n3 / 15 - 437 * n4 / 1440, 17 * n3 / 480 - 37 * n4 / 840, 4397 * n4 / 161280];
const DELTA = [2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45, 7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45, 56 * n3 / 15 - 136 * n4 / 35, 4279 * n4 / 630];

export const ORIGIN = { lon: -79.762, lat: 40.5675 };

// degrees -> UTM 17N metres {e, n}
export function toUtm(lon, lat) {
  const phi = lat * RAD, lam = lon * RAD - LON0, c = 2 * Math.sqrt(n) / (1 + n), s = Math.sin(phi);
  const t = Math.sinh(Math.atanh(s) - c * Math.atanh(c * s));
  const xi1 = Math.atan2(t, Math.cos(lam)), eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 4; j++) { xi += ALPHA[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1); eta += ALPHA[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1); }
  return { e: E0 + K0 * AQ * eta, n: K0 * AQ * xi };
}
// UTM 17N metres -> degrees {lon, lat}
export function fromUtm(e, nn) {
  const xi1 = nn / (K0 * AQ), eta1 = (e - E0) / (K0 * AQ);
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 4; j++) { xi -= BETA[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1); eta -= BETA[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1); }
  const chi = Math.asin(Math.sin(xi) / Math.cosh(eta));
  let phi = chi; for (let j = 1; j <= 4; j++) phi += DELTA[j - 1] * Math.sin(2 * j * chi);
  return { lon: (LON0 + Math.atan2(Math.sinh(eta), Math.cos(xi))) / RAD, lat: phi / RAD };
}
const O = toUtm(ORIGIN.lon, ORIGIN.lat);
// degrees -> the map's metres {x east, y north}
export function toLocal(lon, lat) { const p = toUtm(lon, lat); return { x: p.e - O.e, y: p.n - O.n }; }
// the map's metres -> degrees {lon, lat}
export function toLonLat(x, y) { return fromUtm(x + O.e, y + O.n); }
