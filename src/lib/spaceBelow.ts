/** What the page keeps below an element (padding, room for the dock): measured,
    as it is in rem and grows with the text scale. */
export function spaceBelow(el: HTMLElement): number {
  let sum = 0;
  for (let n: HTMLElement | null = el; n && n !== document.documentElement; n = n.parentElement) {
    const cs = getComputedStyle(n);
    // (a negative margin is the grid's own: 1 % rows hiding the last tile's gap)
    sum += Math.max(0, parseFloat(cs.marginBottom) || 0);
    if (n !== el) sum += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  }
  return sum;
}
