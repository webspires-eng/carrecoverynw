import { redirect } from 'next/navigation';

// Temporary, not permanent: browsers remember a permanent redirect, which makes
// it hard to change the first admin page later.
export default function AdminPage() {
    redirect('/admin/bookings');
}
