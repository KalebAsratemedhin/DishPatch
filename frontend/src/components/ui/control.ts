/**
 * Shared looks for form controls, so inputs, selects, comboboxes and pickers match exactly.
 */

/** The field surface: border, warm fill, hover and focus. */
export const controlSurface =
  'border border-input bg-input-bg shadow-xs transition-[color,background-color,border-color,box-shadow] outline-none placeholder:text-muted-foreground/70 hover:border-input-hover focus-visible:border-primary focus-visible:bg-input-focus focus-visible:ring-4 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/15';

/** A full-size single-line control (input, select trigger). */
export const controlBox = `h-11 w-full min-w-0 rounded-xl px-3.5 text-[0.95rem] ${controlSurface}`;

/** A button that opens a popup and looks like a field (select, combobox, pickers). */
export const triggerBox = `${controlBox} flex cursor-pointer items-center justify-between gap-2 text-left data-popup-open:border-primary data-popup-open:bg-input-focus data-popup-open:ring-4 data-popup-open:ring-primary/15`;

/** Floating panels: dropdown lists, pickers, menus. */
export const popupPanel =
  'origin-(--transform-origin) rounded-2xl border bg-popover p-1.5 text-popover-foreground shadow-[0_16px_40px_-12px_rgb(43_27_20/0.3)] outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0';

/** One option in a list popup. */
export const popupItem =
  'relative flex cursor-pointer items-center gap-2.5 rounded-[0.7rem] px-3 py-2.5 text-sm outline-none select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-muted data-selected:font-medium';
