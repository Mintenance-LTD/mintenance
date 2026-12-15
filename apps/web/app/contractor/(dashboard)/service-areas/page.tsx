import type { Metadata } from 'next';
import { getCurrentUserFromCookies } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { ServiceAreasClient } from './components/ServiceAreasClient';
import { serverSupabase } from '@/lib/api/supabaseServer';

export const metadata: Metadata = {
  title: 'Service Areas | Mintenance',
  description:
    'Manage your service coverage areas and radius to get matched with nearby maintenance jobs.',
};

export default async function ServiceAreasPage() {
  const user = await getCurrentUserFromCookies();

  if (!user || user.role !== 'contractor') {
    redirect('/login');
  }

  const { data: areas, error } = await serverSupabase
    .from('service_areas')
    .select('*')
    .eq('contractor_id', user.id)
    .order('is_active', { ascending: false })
    .order('priority_level', { ascending: false });

  if (error)
    throw new Error('Unable to load your service areas. Please retry.');
  const serviceAreas =
    areas?.map((area) => ({
      id: area.id,
      location:
        area.area_name || [area.city, area.state].filter(Boolean).join(', '),
      city: area.city,
      state: area.state,
      zipCode: area.zip_code,
      country: area.country,
      radius_km: Number(
        area.max_distance_km ?? area.radius_km ?? area.service_radius ?? 25
      ),
      latitude:
        area.center_latitude == null ? undefined : Number(area.center_latitude),
      longitude:
        area.center_longitude == null
          ? undefined
          : Number(area.center_longitude),
      is_active: area.is_active,
      priority: area.priority_level,
    })) || [];

  return <ServiceAreasClient serviceAreas={serviceAreas} />;
}
