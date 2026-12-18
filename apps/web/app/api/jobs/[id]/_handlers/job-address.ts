import { forwardGeocodeUk } from '@/lib/services/geocoding/forward-geocode';

import { splitJobAddress, type JobAddress } from '@/lib/utils/job-address';

export async function resolveJobAddressEdit(
  existing: JobAddress,
  edit: JobAddress
) {
  if (
    [edit.location, edit.city, edit.postcode].every(
      (value) => value === undefined
    )
  )
    return null;
  const previous = splitJobAddress(existing);
  const next = splitJobAddress({
    location: edit.location ?? previous.address,
    city: edit.city ?? previous.city,
    postcode: edit.postcode ?? previous.postcode,
  });
  const format = ({ address, city, postcode }: typeof previous) =>
    [address, city, postcode].filter(Boolean).join(', ');
  const location = format(next);
  // Retain an accurate saved pin when editing only unrelated fields.
  if (location === format(previous)) return null;
  const coordinates = location ? await forwardGeocodeUk(location) : null;
  // Never advertise the previous address's coordinates after a move.
  return { location, coordinates };
}
