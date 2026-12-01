import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { create } from 'zustand';

/** Whether the launch animation is on screen — native chrome (the iOS tab bar) stays hidden meanwhile. */
export const useLaunch = create<{ active: boolean }>(() => ({ active: false }));

// The artwork and its timeline load as their own chunk, so the app's first-load JS stays small.
const LaunchArt = lazy(() => import('./LaunchArt').then((m) => ({ default: m.LaunchArt })));

/**
 * The launch animation: the theme's own background and the MainLine lockup drawn in code (SVG paths
 * from the Jitter export, moved by a pure timeline), filled with the theme accent, aspect-fit in the
 * exact middle of the screen. Then a short fade to the app. It can never trap the user: tap/Escape
 * skips, and a safety timer hands off even if the artwork never loads or reports completion.
 */
export function LaunchScreen({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const done = useRef(false);
  const reduceMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [accent] = useState(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-accent-hex').trim() || '#072EB8');

  const finish = () => {
    if (done.current) return;
    done.current = true;
    setLeaving(true);
    setTimeout(onDone, reduceMotion ? 120 : 360);
  };

  useEffect(() => {
    // The whole choreography is 2.6 s; this only matters if the artwork chunk never loads or stalls.
    const safety = setTimeout(finish, reduceMotion ? 1800 : 5000);
    const skip = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', skip);
    return () => {
      clearTimeout(safety);
      window.removeEventListener('keydown', skip);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="fixed inset-0 z-[var(--z-tooltip)] flex items-center justify-center overflow-hidden bg-bg"
      style={{ opacity: leaving ? 0 : 1, transition: `opacity ${reduceMotion ? 100 : 340}ms cubic-bezier(0.4, 0, 1, 1)` }}
      onPointerDown={finish}
      role="img"
      aria-label="MainLine"
      data-testid="launch-screen"
    >
      {/* The 16:9 scene's artwork sits in its middle ~40%: on portrait screens zoom into the empty margins. */}
      <div className="relative aspect-video w-full max-w-[min(100vw,177.78dvh)] portrait:scale-[1.7]" style={{ color: accent }}>
        <Suspense fallback={null}>
          <LaunchArt reduceMotion={reduceMotion} onEnd={finish} />
        </Suspense>
      </div>
    </div>
  );
}

/** Native apps and installed PWAs play it on every launch; a browser tab once per session. */
export function shouldShowLaunch(isNative: boolean): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(location.search);
  if (params.has('launch')) return true;
  if (navigator.webdriver) return false; // automated tests
  if (isNative || matchMedia('(display-mode: standalone)').matches) return true;
  try {
    if (sessionStorage.getItem('ml.launched')) return false;
    sessionStorage.setItem('ml.launched', '1');
  } catch {
    return false;
  }
  return true;
}
