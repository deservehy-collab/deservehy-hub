import type { CSSProperties } from 'react';
import type { Season } from '../lib/theme';

function Snowflake({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      stroke="var(--color-accent)"
      strokeWidth="1.35"
      strokeLinecap="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M16 3v26M4.7 9.5l22.6 13M27.3 9.5 4.7 22.5" />
      <path d="m13 6 3 3 3-3M13 26l3-3 3 3" />
      <path d="m6.2 13.3 3.7-1.1-1-3.7M25.8 18.7l-3.7 1.1 1 3.7" />
      <path d="m22.1 12.2 3.7 1.1M23.1 8.5l-1 3.7M9.9 19.8l-3.7-1.1M8.9 23.5l1-3.7" />
    </svg>
  );
}

function SnowDot({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="var(--color-accent)"
      aria-hidden="true"
      className={className}
    >
      <circle cx="6" cy="6" r="4.2" />
    </svg>
  );
}

function SakuraPetal({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="var(--color-accent)"
      fillOpacity="0.42"
      stroke="var(--color-accent)"
      strokeWidth="0.9"
      strokeOpacity="0.68"
      aria-hidden="true"
      className={className}
    >
      <path d="M14 23C9 19 6 14 7 9c.7-3.4 3.4-5.2 5.4-3.7L14 7.2l1.6-1.9C17.6 3.8 20.3 5.6 21 9c1 5-2 10-7 14Z" />
    </svg>
  );
}

function SummerLeaf({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="var(--color-accent)"
      fillOpacity="0.28"
      stroke="var(--color-accent)"
      strokeWidth="1"
      strokeOpacity="0.62"
      strokeLinecap="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M22 6C13.5 6 7.5 11.2 6 20c8.8-1.5 14-7.5 16-14Z" />
      <path d="M6.5 19.5c3.5-3.8 7.5-7 12.5-10" fill="none" />
    </svg>
  );
}

function SunMote({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="var(--color-accent)"
      aria-hidden="true"
      className={className}
    >
      <circle cx="8" cy="8" r="5" fillOpacity="0.24" />
      <circle cx="8" cy="8" r="2.2" fillOpacity="0.62" />
    </svg>
  );
}

function AutumnMaple({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="var(--color-accent)"
      fillOpacity="0.4"
      stroke="var(--color-accent)"
      strokeWidth="0.9"
      strokeOpacity="0.72"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M16 3.5 18.2 9.4 23.6 7.6 21 13.2 26.8 14.8 22.2 18.2 23.6 21.8 18.4 20.4 16.8 24.4 15.2 24.4 13.6 20.4 8.4 21.8 9.8 18.2 5.2 14.8 11 13.2 8.4 7.6 13.8 9.4 16 3.5Z" />
      <path d="M16 24.4v4.4" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function AutumnGinkgo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="var(--color-accent)"
      fillOpacity="0.34"
      stroke="var(--color-accent)"
      strokeWidth="0.95"
      strokeOpacity="0.68"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M16 22C9 20 5 14 6.5 8.5c3.5 1.8 6.5 1.2 9.5-1.5 3 2.7 6 3.3 9.5 1.5C27 14 23 20 16 22Z" />
      <path d="M16 14v13" fill="none" />
    </svg>
  );
}

interface ParticleSpec {
  id: number;
  left: string;
  sizeClass: string;
  dur: string;
  delay: string;
  xEnd: string;
  sway: string;
  rotStart: string;
  rotMid: string;
  rotEnd: string;
  opacity: number;
  mobile?: boolean;
  altGlyph?: boolean;
  top?: string;
}

const PARTICLES: readonly ParticleSpec[] = [
  { id: 1, left: '6%', sizeClass: 'h-4 w-4', dur: '17s', delay: '-3s', xEnd: '-40px', sway: '26px', rotStart: '-10deg', rotMid: '35deg', rotEnd: '120deg', opacity: 0.5, mobile: true },
  { id: 2, left: '14%', sizeClass: 'h-2.5 w-2.5', dur: '21s', delay: '-11s', xEnd: '35px', sway: '-20px', rotStart: '0deg', rotMid: '60deg', rotEnd: '150deg', opacity: 0.42, altGlyph: true },
  { id: 3, left: '22%', sizeClass: 'h-5 w-5', dur: '23s', delay: '-16s', xEnd: '-56px', sway: '30px', rotStart: '15deg', rotMid: '-25deg', rotEnd: '95deg', opacity: 0.36 },
  { id: 4, left: '34%', sizeClass: 'h-3 w-3', dur: '18s', delay: '-7s', xEnd: '-28px', sway: '-22px', rotStart: '-20deg', rotMid: '40deg', rotEnd: '140deg', opacity: 0.34, altGlyph: true, mobile: true },
  { id: 5, left: '46%', sizeClass: 'h-3.5 w-3.5', dur: '24s', delay: '-19s', xEnd: '-60px', sway: '18px', rotStart: '5deg', rotMid: '55deg', rotEnd: '165deg', opacity: 0.28 },
  { id: 6, left: '58%', sizeClass: 'h-4 w-4', dur: '19s', delay: '-2s', xEnd: '-78px', sway: '-28px', rotStart: '-15deg', rotMid: '30deg', rotEnd: '105deg', opacity: 0.38, altGlyph: true },
  { id: 7, left: '66%', sizeClass: 'h-5 w-5', dur: '16s', delay: '-9s', xEnd: '-84px', sway: '22px', rotStart: '12deg', rotMid: '-30deg', rotEnd: '85deg', opacity: 0.52, mobile: true },
  { id: 8, left: '74%', sizeClass: 'h-3 w-3', dur: '14s', delay: '-5s', xEnd: '-52px', sway: '-18px', rotStart: '-8deg', rotMid: '45deg', rotEnd: '130deg', opacity: 0.46, altGlyph: true, mobile: true },
  { id: 9, left: '81%', sizeClass: 'h-6 w-6', dur: '20s', delay: '-14s', xEnd: '-96px', sway: '-32px', rotStart: '20deg', rotMid: '-40deg', rotEnd: '75deg', opacity: 0.56 },
  { id: 10, left: '88%', sizeClass: 'h-3.5 w-3.5', dur: '15s', delay: '-1s', xEnd: '-64px', sway: '24px', rotStart: '-18deg', rotMid: '25deg', rotEnd: '115deg', opacity: 0.5, altGlyph: true, mobile: true },
  { id: 11, left: '93%', sizeClass: 'h-4.5 w-4.5', dur: '22s', delay: '-12s', xEnd: '-70px', sway: '-26px', rotStart: '8deg', rotMid: '65deg', rotEnd: '160deg', opacity: 0.48 },
  { id: 12, left: '3%', sizeClass: 'h-6 w-6', dur: '24s', delay: '-17s', xEnd: '48px', sway: '-22px', rotStart: '-12deg', rotMid: '28deg', rotEnd: '100deg', opacity: 0.44, altGlyph: true },
  { id: 13, left: '70%', sizeClass: 'h-2.5 w-2.5', dur: '13s', delay: '-8s', xEnd: '-44px', sway: '16px', rotStart: '0deg', rotMid: '50deg', rotEnd: '145deg', opacity: 0.44, altGlyph: true, mobile: true },
  { id: 14, left: '96%', sizeClass: 'h-3 w-3', dur: '18s', delay: '-6s', xEnd: '-58px', sway: '-18px', rotStart: '10deg', rotMid: '-35deg', rotEnd: '90deg', opacity: 0.4 },
];

const SUMMER_SWAYS = [
  { id: 101, left: '9%', top: '24%', sizeClass: 'h-3.5 w-3.5', dur: '11s', delay: '-2s', sway: '14px', opacity: 0.46, mobile: true },
  { id: 102, left: '26%', top: '68%', sizeClass: 'h-2.5 w-2.5', dur: '14s', delay: '-7s', sway: '-12px', opacity: 0.36 },
  { id: 103, left: '72%', top: '42%', sizeClass: 'h-4 w-4', dur: '12s', delay: '-4s', sway: '18px', opacity: 0.42, mobile: true },
  { id: 104, left: '89%', top: '72%', sizeClass: 'h-3 w-3', dur: '15s', delay: '-9s', sway: '-14px', opacity: 0.38 },
];

function renderSeasonalGlyph(
  season: Season,
  altGlyph: boolean | undefined,
  className: string,
) {
  if (season === 'winter') {
    return altGlyph ? (
      <SnowDot className={className} />
    ) : (
      <Snowflake className={className} />
    );
  }
  if (season === 'spring') {
    return <SakuraPetal className={className} />;
  }
  if (season === 'autumn') {
    return altGlyph ? (
      <AutumnGinkgo className={className} />
    ) : (
      <AutumnMaple className={className} />
    );
  }
  return altGlyph ? (
    <SunMote className={className} />
  ) : (
    <SummerLeaf className={className} />
  );
}

/**
 * Lightweight GPU-composited drifting seasonal atmosphere:
 * winter snow, spring sakura petals, summer breeze leaves & sun motes,
 * autumn falling maple & ginkgo leaves. Respects prefers-reduced-motion.
 */
export function SeasonMarginOrnaments({ season }: { season: Season }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {PARTICLES.map((p) => {
        const style = {
          left: p.left,
          top: 0,
          '--drift-dur': p.dur,
          '--drift-delay': p.delay,
          '--drift-x': p.xEnd,
          '--drift-sway': p.sway,
          '--drift-rot-start': p.rotStart,
          '--drift-rot-mid': p.rotMid,
          '--drift-rot-end': p.rotEnd,
          '--drift-opacity': String(p.opacity),
        } as CSSProperties;

        return (
          <div
            key={`${season}-${p.id}`}
            style={style}
            className={
              p.mobile
                ? 'season-particle-drift absolute'
                : 'season-particle-drift absolute hidden sm:block'
            }
          >
            {renderSeasonalGlyph(season, p.altGlyph, p.sizeClass)}
          </div>
        );
      })}

      {season === 'summer' &&
        SUMMER_SWAYS.map((m) => {
          const style = {
            left: m.left,
            top: m.top,
            '--drift-dur': m.dur,
            '--drift-delay': m.delay,
            '--drift-sway': m.sway,
            '--drift-opacity': String(m.opacity),
          } as CSSProperties;

          return (
            <div
              key={m.id}
              style={style}
              className={
                m.mobile
                  ? 'season-particle-sway absolute'
                  : 'season-particle-sway absolute hidden sm:block'
              }
            >
              <SunMote className={m.sizeClass} />
            </div>
          );
        })}
    </div>
  );
}
