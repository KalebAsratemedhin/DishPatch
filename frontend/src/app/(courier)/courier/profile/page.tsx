import type { Metadata } from 'next';
import { CourierProfile } from '@/components/courier/courier-profile';

export const metadata: Metadata = { title: 'Profile' };

export default function ProfilePage() {
  return <CourierProfile />;
}
