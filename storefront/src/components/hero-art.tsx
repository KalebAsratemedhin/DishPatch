/** A bowl, chopsticks, a pizza slice and steam: the home page's illustration (decorative). */
export function HeroArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 420 360" aria-hidden="true" className={className}>
      <defs>
        <radialGradient id="hero-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#e07a5c" stopOpacity="0.35" />
          <stop offset="1" stopColor="#e07a5c" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="210" cy="190" r="170" fill="url(#hero-glow)" />
      {/* Plate */}
      <ellipse cx="200" cy="250" rx="150" ry="34" fill="#1d120d" opacity="0.55" />
      <ellipse cx="200" cy="236" rx="150" ry="34" fill="#fff7ec" />
      <ellipse cx="200" cy="236" rx="118" ry="24" fill="#fbe9d2" />
      {/* Bowl */}
      <path d="M100 168h200c0 50-45 84-100 84s-100-34-100-84Z" fill="#e07a5c" />
      <path
        d="M118 196c18 30 48 46 82 46s64-16 82-46"
        stroke="#fff7ec"
        strokeOpacity=".35"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
      <ellipse cx="200" cy="168" rx="100" ry="20" fill="#f2b84b" />
      {/* Noodles and toppings */}
      <path
        d="M128 168c14-10 26 8 40-2s26 8 40-2 26 8 40-2 22 6 30 0"
        stroke="#fff7ec"
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="160" cy="160" r="12" fill="#fff7ec" />
      <circle cx="160" cy="160" r="5" fill="#f2b84b" />
      <path d="M220 154l18 4-6 10-16-3Z" fill="#7aa36b" />
      <path d="M246 162l14 2-4 8-12-2Z" fill="#7aa36b" />
      {/* Chopsticks */}
      <path d="M262 70 196 160" stroke="#5c463a" strokeWidth="7" strokeLinecap="round" />
      <path d="M290 78 214 162" stroke="#5c463a" strokeWidth="7" strokeLinecap="round" />
      {/* Steam */}
      <g stroke="#fff7ec" strokeOpacity=".5" strokeWidth="4" fill="none" strokeLinecap="round">
        <path d="M150 130c-10-14 10-22 0-36s10-22 0-36" />
        <path d="M200 122c-10-14 10-22 0-36" />
      </g>
      {/* Pizza slice */}
      <g transform="translate(318 214) rotate(18)">
        <path d="M0 0 70 -16 44 52Z" fill="#f2b84b" />
        <path d="M0 0 70 -16" stroke="#c98a2b" strokeWidth="8" strokeLinecap="round" />
        <circle cx="34" cy="6" r="6" fill="#c2452d" />
        <circle cx="46" cy="24" r="5" fill="#c2452d" />
        <circle cx="30" cy="22" r="3" fill="#7aa36b" />
      </g>
      {/* Sparkles */}
      <g fill="#f2b84b">
        <path d="M70 90l4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" />
        <path d="M352 120l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" />
      </g>
    </svg>
  );
}
