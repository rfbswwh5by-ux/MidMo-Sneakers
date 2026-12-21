// iOS Safari gives native date and time fields a wide intrinsic minimum width,
// so they are told to shrink inside their column instead of pushing past the
// right edge of a phone screen.
export const DATE_INPUT = "block w-full max-w-full min-w-0 box-border appearance-none";

// The wrapper a date or time field sits in, so nothing can spill out of it.
export const DATE_FIELD = "min-w-0 overflow-hidden";