/** Where the countdown that can be seen is on screen: the clock of the card, or the one of the pill when the card is minimised. Nothing when there is no clock or it is scrolled out of the card. */
export function countdownRect(): DOMRect | null {
  for (const clock of document.querySelectorAll('[data-countdown]')) {
    if (clock.closest('[hidden]')) {continue;}
    const rect = clock.getBoundingClientRect();
    const scroller = clock.closest('.retro-body')?.getBoundingClientRect();
    const clipped = scroller !== undefined && scroller.height > 0 && (rect.bottom <= scroller.top || rect.top >= scroller.bottom);
    if (rect.width > 0 && !clipped) {return rect;}
  }
  return null;
}
