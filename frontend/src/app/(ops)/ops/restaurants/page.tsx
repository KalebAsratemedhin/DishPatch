import type { Metadata } from 'next';
import { Restaurants } from '@/components/ops/restaurants';

export const metadata: Metadata = { title: 'Restaurants' };

export default function RestaurantsPage() {
  return <Restaurants />;
}
