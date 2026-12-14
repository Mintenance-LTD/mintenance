import { redirect } from 'next/navigation';

// Keep bookmarked links working. The wizard offers a private photo check
// before the homeowner chooses which photos to share with contractors.
export default function MaintenancePhotoCheck() {
  redirect('/jobs/create');
}
