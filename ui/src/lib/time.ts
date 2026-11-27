// Times of day as the app writes them: the reader's own clock, so a turn header and a stamp line under it agree.

/** "4:10 AM" (or "04:10", by the reader's locale). */
export const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
