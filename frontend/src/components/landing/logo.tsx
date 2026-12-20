import { cn } from '@/lib/utils';

/** Map pin with a steaming bowl inside. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8', className)}>
      <path
        d="M16 2C9.4 2 4 7.2 4 13.7 4 22.4 16 30 16 30s12-7.6 12-16.3C28 7.2 22.6 2 16 2Z"
        className="fill-tomato"
      />
      <path d="M9.5 13.5h13a6.5 6.5 0 0 1-13 0Z" fill="#fff" />
      <path
        d="M13 11c0-1.2 1.2-1.4 1.2-2.6M17.6 11c0-1.2 1.2-1.4 1.2-2.6"
        stroke="#fff"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className="font-display text-xl font-semibold tracking-tight">Dishpatch</span>
    </span>
  );
}
