import { fit, bounds, project, move, visibleTiles } from '../streetProjection';
const frame = { width: 390, height: 473 };
const region = {
  latitude: 52.806,
  longitude: -2.116,
  latitudeDelta: 0.09,
  longitudeDelta: 0.16,
};
const camera = fit(region, frame);
it('centres the saved base and fits both spans', () => {
  const pin = project(region, camera, frame);
  expect(pin.left).toBeCloseTo(195);
  expect(pin.top).toBeCloseTo(236.5);
  const area = bounds(camera, frame);
  expect(area.latitude).toBeCloseTo(region.latitude);
  expect(area.latitudeDelta).toBeGreaterThanOrEqual(0.0899);
  expect(area.longitudeDelta).toBeGreaterThanOrEqual(0.1599);
});
it('keeps pins registered during pan, pinch, and recenter', () => {
  const next = move(camera, 50, -31);
  expect(project(region, next, frame).left).toBeCloseTo(245);
  expect(project(region, next, frame).top).toBeCloseTo(205.5);
  const zoom = move(next, 0, 0, 2);
  expect(bounds(zoom, frame).longitudeDelta).toBeCloseTo(
    bounds(next, frame).longitudeDelta / 2
  );
  expect(project(bounds(next, frame), zoom, frame).left).toBeCloseTo(195);
});
it('loads only tiles intersecting the screen and wraps the date line', () => {
  const tiles = visibleTiles(
    fit({ ...region, longitude: 179.999 }, frame),
    frame
  );
  expect(tiles.length).toBeGreaterThan(1);
  for (const t of tiles) {
    const [z, x, y] = t.key.split('/').map(Number) as [number, number, number];
    expect(x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z).toBe(true);
    expect(
      t.left < frame.width &&
        t.top < frame.height &&
        t.left + t.width > 0 &&
        t.top + t.height > 0
    ).toBe(true);
  }
});
