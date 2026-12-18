import { redirect } from 'next/navigation';

// Old connections bookmarks now open the contractor's existing relationships.
export default function ConnectionsPage() {
  redirect('/contractor/customers');
}
