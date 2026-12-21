'use client';

import { LocateFixed, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

/** The home page search: sends the customer to Discover with their query or location. */
export function HomeSearch() {
  const router = useRouter();
  const [text, setText] = useState('');
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const q = text.trim();
    router.push(q ? `/discover?q=${encodeURIComponent(q)}` : '/discover');
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row" role="search">
      <div className="relative flex-1">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-espresso/50"
        />
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Pizza, ramen, a restaurant or your street"
          aria-label="Search restaurants"
          className="h-14 w-full rounded-2xl bg-cream pr-4 pl-12 text-base text-espresso outline-none placeholder:text-espresso/45 focus-visible:ring-4 focus-visible:ring-saffron/40 [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <button
        type="submit"
        className="h-14 rounded-2xl bg-[#e07a5c] px-6 font-medium text-espresso hover:bg-[#e8896b] focus-visible:ring-4 focus-visible:ring-saffron/40 focus-visible:outline-none"
      >
        Find food
      </button>
      <Link
        href="/discover?near=1"
        className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl border border-cream/25 px-5 font-medium text-cream hover:bg-cream/10"
      >
        <LocateFixed className="size-4" /> Near me
      </Link>
    </form>
  );
}
