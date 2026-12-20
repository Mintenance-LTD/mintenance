// Slippy map coordinates in Web Mercator. One world = 256 * 2^zoom points.
export type Point = { latitude: number; longitude: number };
export type Bounds = Point & { latitudeDelta: number; longitudeDelta: number };
export type Frame = { width: number; height: number };
const rad = Math.PI / 180;
const limit = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const mercY = (lat: number) =>
  (1 -
    Math.asinh(Math.tan(limit(lat, -85.05112878, 85.05112878) * rad)) /
      Math.PI) /
  2;
const inverse = (y: number) =>
  Math.atan(Math.sinh(Math.PI * (1 - 2 * limit(y, 0, 1)))) / rad;
const wrap = (x: number) => x - Math.floor(x);
export function fit(r: Bounds, f: Frame) {
  const w = r.longitudeDelta / 360;
  const h =
    mercY(r.latitude - r.latitudeDelta / 2) -
    mercY(r.latitude + r.latitudeDelta / 2);
  const size = limit(
    Math.min(f.width / w, f.height / h),
    256 * 16,
    256 * 2 ** 18
  );
  return { x: wrap((r.longitude + 180) / 360), y: mercY(r.latitude), size };
}
export type Camera = ReturnType<typeof fit>;
export function bounds(c: Camera, f: Frame): Bounds {
  const half = f.height / (2 * c.size);
  return {
    latitude: inverse(c.y),
    longitude: wrap(c.x) * 360 - 180,
    latitudeDelta: inverse(c.y - half) - inverse(c.y + half),
    longitudeDelta: (f.width * 360) / c.size,
  };
}
export function move(c: Camera, dx: number, dy: number, ratio = 1) {
  return {
    x: wrap(c.x - dx / c.size),
    y: limit(c.y - dy / c.size, 0, 1),
    size: limit(c.size * ratio, 256 * 16, 256 * 2 ** 18),
  };
}
export function project(p: Point, c: Camera, f: Frame) {
  return {
    left:
      f.width / 2 +
      (wrap((p.longitude + 180) / 360 - c.x + 0.5) - 0.5) * c.size,
    top: f.height / 2 + (mercY(p.latitude) - c.y) * c.size,
  };
}
export function visibleTiles(c: Camera, f: Frame) {
  const z = Math.round(Math.log2(c.size / 256)),
    n = 2 ** z,
    side = c.size / n;
  const x0 = c.x * c.size - f.width / 2,
    y0 = c.y * c.size - f.height / 2;
  const result = [];
  for (let x = Math.floor(x0 / side); x * side < x0 + f.width; x++) {
    for (
      let y = Math.max(0, Math.floor(y0 / side));
      y < n && y * side < y0 + f.height;
      y++
    ) {
      result.push({
        key: [z, ((x % n) + n) % n, y].join('/'),
        left: x * side - x0,
        top: y * side - y0,
        width: side + 0.5,
        height: side + 0.5,
      });
    }
  }
  return result;
}

// The discovery map extends behind the floating search bar and controls.
// Centre the selected pin between them while keeping the full tile canvas.
export function discoveryFrame(frame: Frame) {
  const top = 124 + 48; // search, trade chips and pin height
  const bottom = 94; // location and coverage controls
  const usable = Math.max(24, frame.height - top - bottom);
  return {
    fitFrame: {
      width: Math.max(48, frame.width - 90),
      // Fit results already adds a 1.8x vertical margin around the pins.
      height: Math.min(frame.height, usable * 1.6),
    },
    offsetY: (top - bottom) / 2,
  };
}
