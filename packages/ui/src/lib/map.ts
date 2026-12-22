/** Shared by the maps (Leaflet + OpenStreetMap). */

/** Public OpenStreetMap tiles (their usage policy requires this attribution). */
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

/** The brand's map pin: a terracotta marker with a bowl, like the logo. */
export const PIN_HTML = `<svg viewBox="0 0 32 40" width="40" height="50" aria-hidden="true">
  <path d="M16 1C8 1 1.5 7.3 1.5 15.2 1.5 26 16 39 16 39s14.5-13 14.5-23.8C30.5 7.3 24 1 16 1Z" fill="#b84a2b" stroke="#fff" stroke-width="2"/>
  <path d="M9.5 14.5h13a6.5 6.5 0 0 1-13 0Z" fill="#fff"/>
  <path d="M13 12c0-1.2 1.2-1.4 1.2-2.6M17.6 12c0-1.2 1.2-1.4 1.2-2.6" stroke="#fff" stroke-width="1.4" stroke-linecap="round" fill="none"/>
</svg>`;

/** Where the order goes: the same pin in espresso, with a house. */
export const HOME_PIN_HTML = `<svg viewBox="0 0 32 40" width="40" height="50" aria-hidden="true">
  <path d="M16 1C8 1 1.5 7.3 1.5 15.2 1.5 26 16 39 16 39s14.5-13 14.5-23.8C30.5 7.3 24 1 16 1Z" fill="#2b1b14" stroke="#fff" stroke-width="2"/>
  <path d="M9.5 15 16 9l6.5 6v6.5h-4.7v-4h-3.6v4H9.5Z" fill="#fff"/>
</svg>`;

/** The courier: a round green badge with a bike. */
export const COURIER_HTML = `<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="11" fill="#2f8f5b" stroke-width="1.6"/>
  <g transform="translate(5 4.6) scale(.58)"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></g>
</svg>`;

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
