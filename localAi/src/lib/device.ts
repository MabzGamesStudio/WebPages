/** iPhone, iPod and iPad (iPadOS reports itself as a Mac with a touch screen). */
export const isIOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
