import type { Metadata } from 'next';
import { ApplyForm } from '@/components/courier/apply-form';

export const metadata: Metadata = { title: 'Deliver with Dishpatch' };

export default function ApplyPage() {
  return <ApplyForm />;
}
