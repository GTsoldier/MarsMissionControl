// Decides which screen refreshes get a new picture. A 240 Hz display asks for 240 pictures a second; the game needs
// about 60, fewer while nothing moves and fewer still when the window is not the one in use. The rest of the time the
// computer idles.
const IDLE_AFTER = 1200; // ms without movement or input

export function createFramePacer({ target = 60, idle = 30, aside = 15 } = {}) {
  const gaps = [];
  let refresh = 1000 / 60, seen = 0, drawn = -Infinity, awake = 0, every = 1, full = true;
  const wake = () => { awake = performance.now(); };
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'resize', 'focus']) window.addEventListener(type, wake, { passive: true });

  // Whole numbers of refreshes, so that motion stays even: 240 Hz gives 60, 144 gives 72, 165 gives 55.
  const divide = (fps) => Math.max(1, Math.round(1000 / refresh / fps));

  return {
    calm: false, // nothing worth watching, and the time between pictures is needed: 20 a second, unless someone moves the view
    wake,
    /** Pictures per second when something moves. */
    get rate() { return 1000 / refresh / divide(target); },
    /** Whether the picture just allowed belongs to the full rate (its timing says how fast the computer is). */
    get full() { return full; },
    /** Call at every refresh; moving: something changed in the last picture. True if this refresh gets a picture. */
    tick(now, moving) {
      const gap = now - seen;
      seen = now;
      if (gap > 1 && gap < 100) {
        gaps.push(gap);
        if (gaps.length === 40) { // the display's own pace: refreshes that did not have to wait for a picture
          gaps.sort((a, b) => a - b);
          refresh = gaps[10];
          gaps.length = 0;
        }
      }
      const calm = this.calm && now - awake > IDLE_AFTER;
      if (moving && !this.calm) awake = now;
      const still = !calm && now - awake > IDLE_AFTER, away = !document.hasFocus();
      full = !still && !away && !calm;
      every = divide(calm ? 20 : still ? (away ? aside : idle) : away ? idle : target);
      if (now - drawn < (every - 0.5) * refresh) return false;
      drawn = now;
      return true;
    },
  };
}
