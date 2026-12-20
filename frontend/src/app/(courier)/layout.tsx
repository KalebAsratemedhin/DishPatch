import Link from 'next/link';

/** Mobile-first layout for couriers (responsive web pages, not a PWA). */
export default function CourierLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-md flex-col">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <Link href="/" className="font-semibold">
          Dishpatch
        </Link>
        <span className="text-sm text-muted-foreground">Courier</span>
      </header>
      <main className="flex-1 p-4">{children}</main>
    </div>
  );
}
