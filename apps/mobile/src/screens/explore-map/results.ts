import type { CoverageArea } from './useCoverageAreas';
import { distanceKm } from './viewmodels/discoverRowMapper';
import type { JobMapItem, MapRegion } from './viewmodels/ExploreMapViewModel';
export function coverageFor(job: JobMapItem, areas: CoverageArea[]) {
  return areas.find(
    (area) =>
      distanceKm(
        area.centerLatitude,
        area.centerLongitude,
        job.latitude,
        job.longitude
      ) <= area.radiusKm
  );
}

export const budget = (job: JobMapItem) =>
  job.budget_max || job.budget_min || job.budget || 0;
export const urgent = (job: JobMapItem) =>
  ['urgent', 'emergency', 'high'].includes(job.urgency);
export const orders = [
  'Nearest',
  'Best match',
  'Newest',
  'Highest budget',
] as const;
export type Order = (typeof orders)[number];
export function orderJobs(
  jobs: JobMapItem[],
  order: Order,
  urgentOnly: boolean,
  priced: boolean
) {
  const items = jobs.filter(
    (j) => (!urgentOnly || urgent(j)) && (!priced || budget(j) > 0)
  );
  if (order === 'Best match')
    items.sort(
      (a, b) =>
        (b.matchScore ?? -1) - (a.matchScore ?? -1) || a.distance - b.distance
    );
  else if (order === 'Highest budget')
    items.sort((a, b) => budget(b) - budget(a));
  else if (order === 'Newest')
    items.sort(
      (a, b) =>
        (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)
    );
  else items.sort((a, b) => a.distance - b.distance);
  return items;
}
// Group nearby pins in screen space without shifting any job coordinates.
export function pinGroups(
  jobs: JobMapItem[],
  viewport: MapRegion,
  width: number,
  height: number,
  selected?: string
) {
  const groups: JobMapItem[][] = [];
  const first = jobs.find((j) => j.id === selected);
  for (const item of first
    ? [first, ...jobs.filter((j) => j !== first)]
    : jobs) {
    if (!Number.isFinite(item.latitude) || !Number.isFinite(item.longitude))
      continue;
    const group = groups.find(
      ([anchor]) =>
        anchor &&
        Math.abs(anchor.latitude - item.latitude) * height <
          50 * viewport.latitudeDelta &&
        Math.abs(anchor.longitude - item.longitude) * width <
          86 * viewport.longitudeDelta
    );
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups;
}
