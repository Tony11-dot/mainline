import { useEffect, useRef } from 'react';
import { CALM_TOTAL_MS, CANVAS, LAUNCH_DURATION_MS, calmOpacity, launchPose } from './timeline';
import { LETTERS, MARK } from './scene';
import { BUILD_PIECES, BUILD_STROKE } from './build';

/**
 * The launch lockup drawn in code: SVG paths from the Jitter export, positioned every frame from the
 * pure timeline (requestAnimationFrame, no React re-render, no layout). Fills are `currentColor`, which
 * the screen sets to the theme accent. Calls `onEnd` once the choreography (or the calm fade) is over.
 */
export function LaunchArt({ reduceMotion, onEnd }: { reduceMotion: boolean; onEnd: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const mark = useRef<SVGGElement>(null);
  const group = useRef<SVGGElement>(null);
  const letters = useRef<(SVGPathElement | null)[]>([]);
  const strokes = useRef<(SVGPathElement | null)[]>([]);

  useEffect(() => {
    let raf = 0;
    let start: number | undefined;
    let ended = false;
    const draw = (ms: number) => {
      const pose = launchPose(reduceMotion ? LAUNCH_DURATION_MS : ms);
      const k = MARK.size / MARK.box;
      mark.current?.setAttribute(
        'transform',
        `translate(${pose.mark.x} ${pose.mark.y}) scale(${pose.mark.scale}) scale(${k}) translate(${-MARK.box / 2} ${-MARK.box / 2})`,
      );
      pose.build.forEach((p, i) => {
        const el = strokes.current[i];
        if (!el) return;
        el.setAttribute('stroke-dashoffset', String(1 - (reduceMotion ? 1 : p)));
        el.setAttribute('visibility', reduceMotion || p > 0 ? 'visible' : 'hidden');
      });
      group.current?.setAttribute('transform', `translate(${pose.group.x} ${pose.group.y})`);
      pose.letters.forEach((l, i) => {
        const el = letters.current[i];
        if (!el) return;
        el.setAttribute('transform', `translate(${l.x} 0)`);
        el.setAttribute('opacity', String(reduceMotion ? 1 : l.opacity));
      });
      if (reduceMotion) svg.current?.setAttribute('opacity', String(calmOpacity(ms)));
    };
    draw(0);
    const tick = (now: number) => {
      start ??= now;
      const ms = now - start;
      draw(ms);
      if (ms >= (reduceMotion ? CALM_TOTAL_MS : LAUNCH_DURATION_MS)) {
        if (!ended) {
          ended = true;
          onEnd();
        }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <svg ref={svg} viewBox={`0 0 ${CANVAS.w} ${CANVAS.h}`} preserveAspectRatio="xMidYMid meet" className="block h-full w-full" fill="currentColor" aria-hidden>
      <g ref={mark} transform={`translate(${CANVAS.w / 2} ${CANVAS.h / 2}) scale(0)`} fillRule="evenodd">
        <defs>
          {/* The knight is revealed through strokes drawn along its own centre lines: it builds itself. */}
          <mask id="ml-build" maskUnits="userSpaceOnUse" x={0} y={0} width={MARK.box} height={MARK.box}>
            {BUILD_PIECES.map((b, i) => (
              <path
                key={b.name}
                ref={(el) => {
                  strokes.current[i] = el;
                }}
                d={b.d}
                pathLength={1}
                fill="none"
                stroke="#fff"
                strokeWidth={BUILD_STROKE}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="1 1"
                strokeDashoffset={1}
                visibility="hidden"
              />
            ))}
          </mask>
        </defs>
        <g mask="url(#ml-build)">
          {MARK.layers.map((l, i) => (
            <path key={i} d={l.d} fillOpacity={l.o} />
          ))}
        </g>
      </g>
      <g ref={group}>
        {LETTERS.map((l, i) => (
          <path
            key={i}
            ref={(el) => {
              letters.current[i] = el;
            }}
            d={l.d}
            opacity={0}
          />
        ))}
      </g>
    </svg>
  );
}
