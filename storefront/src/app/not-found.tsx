import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <h1 className="font-heading text-3xl font-semibold">We couldn’t find this page</h1>
      <p className="text-muted-foreground">Check the ordering link you were given.</p>
      <Link href="/" className="text-primary hover:underline">
        About online ordering
      </Link>
    </main>
  );
}
