import type { Season } from '../lib/theme';

interface IconProps {
  className?: string;
}

function baseProps(className?: string) {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className: className ?? 'h-4 w-4 shrink-0',
  };
}

/** Small minimalist seasonal emblem beside the header brand name. */
export function SeasonBrandIcon({
  season,
  className,
}: {
  season: Season;
  className?: string;
}) {
  const cls = className ?? 'h-[18px] w-[18px] shrink-0';

  if (season === 'spring') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <g fill="var(--color-accent)" opacity="0.88">
          <ellipse cx="12" cy="6.8" rx="3.1" ry="4.4" />
          <ellipse cx="12" cy="6.8" rx="3.1" ry="4.4" transform="rotate(72 12 12)" />
          <ellipse cx="12" cy="6.8" rx="3.1" ry="4.4" transform="rotate(144 12 12)" />
          <ellipse cx="12" cy="6.8" rx="3.1" ry="4.4" transform="rotate(216 12 12)" />
          <ellipse cx="12" cy="6.8" rx="3.1" ry="4.4" transform="rotate(288 12 12)" />
        </g>
        <circle cx="12" cy="12" r="2.2" fill="var(--color-surface)" />
        <circle cx="12" cy="12" r="1.1" fill="var(--color-accent)" />
      </svg>
    );
  }

  if (season === 'summer') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path
          d="M19 5c-7 0-12 4.2-13.5 11.5C11.5 17.8 18.2 13.5 19 5Z"
          fill="var(--color-accent)"
          opacity="0.82"
        />
        <path
          d="M6.2 18.2c2.5-3.4 6.2-6.8 10.6-9.4"
          stroke="var(--color-surface)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (season === 'autumn') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path
          d="M12 3.2 14.3 8l4.4-1.2-1.8 4.4 3.4 2.4-4.2 1.2-.8 2.8L12 15.8l-3.3 1.8-.8-2.8-4.2-1.2 3.4-2.4L5.3 6.8 9.7 8 12 3.2Z"
          fill="var(--color-accent)"
          opacity="0.88"
        />
        <path
          d="M12 15.8v4.5"
          stroke="var(--color-accent)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
      <g stroke="var(--color-accent)" strokeWidth="1.7" strokeLinecap="round">
        <path d="M12 3.5v17" />
        <path d="M4.6 7.8l14.8 8.4" />
        <path d="M19.4 7.8 4.6 16.2" />
        <path d="m10 5.5 2 2 2-2" />
        <path d="m10 18.5 2-2 2 2" />
      </g>
    </svg>
  );
}

export function BrandMarkIcon({ className }: IconProps) {
  return <SeasonBrandIcon season="spring" className={className} />;
}

export function SunIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
    </svg>
  );
}

export function MoonIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  );
}

export function RotateCcwIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

export function ArrowRightIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

export function ArrowUpRightIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M7 17 17 7" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

export function ArrowLeftIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </svg>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function XIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

export function CalendarIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

export function StarIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M12 3.2 14.7 8.7l6.1.9-4.4 4.3 1 6-5.4-2.9-5.4 2.9 1-6-4.4-4.3 6.1-.9L12 3.2Z" />
    </svg>
  );
}

export function StarFilledIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className ?? 'h-3.5 w-3.5 shrink-0'}
    >
      <path d="M12 2.9 14.8 8.6l6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.4 6.3-.9L12 2.9Z" />
    </svg>
  );
}

export function GitForkIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="18" r="2.5" />
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <path d="M6 8.5V10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8.5" />
      <path d="M12 12v3.5" />
    </svg>
  );
}

export function ScaleIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M12 3v18" />
      <path d="M5 7h14" />
      <path d="m3 14 2.5-7L8 14a3 3 0 0 1-5 0Z" />
      <path d="m16 14 2.5-7L21 14a3 3 0 0 1-5 0Z" />
      <path d="M8 21h8" />
    </svg>
  );
}

export function ClockIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function MessageSquareIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M21 14a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v8Z" />
    </svg>
  );
}

export function ChevronUpIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m6 14 6-6 6 6" />
    </svg>
  );
}

export function ChevronDownIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ChevronLeftIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

export function ChevronRightIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

export function CodeBracketIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m8 8-5 4 5 4" />
      <path d="m16 8 5 4-5 4" />
      <path d="m13.5 5-3 14" />
    </svg>
  );
}

export function GlobeIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 0 1 0 18" />
      <path d="M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}

export function LayersIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </svg>
  );
}

export function LockIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
    </svg>
  );
}

export function ShieldCheckIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M12 3 5 6v6c0 4.6 3 8.1 7 9.5 4-1.4 7-4.9 7-9.5V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function LogOutIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M9.5 4.5h-4a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5h4" />
      <path d="m15.5 8 4 4-4 4" />
      <path d="M19.5 12h-10" />
    </svg>
  );
}

export function EyeIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}

export function EyeOffIcon({ className }: IconProps) {
  return (
    <svg {...baseProps(className)}>
      <path d="M9.9 5.9A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a15.3 15.3 0 0 1-3.1 4" />
      <path d="M6.4 8.2C4 10 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.2-1" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      <path d="M3.5 3.5l17 17" />
    </svg>
  );
}
