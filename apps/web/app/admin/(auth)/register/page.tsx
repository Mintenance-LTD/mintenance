import { redirect } from 'next/navigation';

// Staff accounts are created only by existing, recently verified administrators.
export default function AdminRegisterPage() {
  redirect('/admin/users');
}
