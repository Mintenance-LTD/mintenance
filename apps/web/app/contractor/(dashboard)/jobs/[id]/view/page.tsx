import { redirect } from 'next/navigation';

// Keep saved and shared links working through the same authorised brief.
export default async function JobView({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect('/contractor/bid/' + encodeURIComponent(id) + '/details');
}
