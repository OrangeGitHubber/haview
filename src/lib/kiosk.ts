/** a kiosk screen (Chromium --kiosk, cage): a new tab there can't be closed again */
export const onKiosk = () => window.matchMedia('(display-mode: fullscreen)').matches;
