import {
  SCAN_LIMIT,
  SCAN_MS,
  SAMPLE_MS,
  WallScanSelector,
} from '@mintenance/shared/wall-scan/wallScan';

function edge(x: number, left = 80, right = 180) {
  return new Uint8Array(160 * 160).map((_, i) => (i % 160 < x ? left : right));
}

describe('wall scan selection', () => {
  it('filters exposure and missing detail without inferring damage', () => {
    const scan = new WallScanSelector();
    expect(scan.push(edge(80, 3, 7), 0).hint).toBe('dark');
    expect(scan.push(edge(80, 250, 255), 400).hint).toBe('glare');
    const gradient = new Uint8Array(25600).map((_, i) => 55 + (i % 160));
    expect(scan.push(gradient, 800).hint).toBe('soft');
  });

  it('upgrades a soft view and skips repeats after exposure shifts', () => {
    const scan = new WallScanSelector();
    expect(scan.push(edge(75, 95, 105), 0).index).toBe(0);
    expect(scan.push(edge(75, 75, 125), 400).index).toBe(0);
    expect(scan.push(edge(75, 90, 140), 2400).hint).toBe('repeat');
    expect(scan.push(edge(25), 2800).index).toBe(1);
    expect(scan.push(edge(40), 2700).index).toBe(-1);
  });

  it('bounds the gallery while covering a full pass', () => {
    const scan = new WallScanSelector();
    const times: number[] = [];
    for (let ms = 0; ms < SCAN_MS; ms += SAMPLE_MS) {
      const result = scan.push(edge(10 + (ms / SAMPLE_MS) * 4), ms);
      if (result.index >= 0) times[result.index] = ms;
    }
    expect(times).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect(times).toHaveLength(SCAN_LIMIT);
    expect(scan.push(edge(140), SCAN_MS).index).toBe(-1);
  });
});
