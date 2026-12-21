import Link from 'next/link';
import { Button } from '@dishpatch/ui/components/button';

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Button render={<Link href="/" />}>Back home</Button>
    </main>
  );
}
