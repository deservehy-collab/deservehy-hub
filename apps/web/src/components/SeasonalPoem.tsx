import { useCallback, useEffect, useMemo, useState } from 'react';
import { getPoemsForTheme, type SeasonalPoem as SeasonalPoemItem } from '../data/seasonalPoems';
import { useTheme } from '../lib/theme';
import { RotateCcwIcon } from './Icons';

const AUTO_ROTATE_MS = 18000;

function createShuffledOrder(length: number, avoidFirst?: number): number[] {
  const order = Array.from({ length }, (_, idx) => idx);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = order[i];
    const target = order[j];
    if (current !== undefined && target !== undefined) {
      order[i] = target;
      order[j] = current;
    }
  }

  if (avoidFirst !== undefined && length > 1 && order[0] === avoidFirst) {
    const swapIdx = 1 + Math.floor(Math.random() * (length - 1));
    const first = order[0];
    const candidate = order[swapIdx];
    if (first !== undefined && candidate !== undefined) {
      order[0] = candidate;
      order[swapIdx] = first;
    }
  }

  return order;
}

function SeasonalPoemDeck({ poems }: { poems: SeasonalPoemItem[] }) {
  const [deck, setDeck] = useState<{ order: number[]; cursor: number }>(() => ({
    order: createShuffledOrder(poems.length),
    cursor: 0,
  }));
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    setReducedMotion(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  const nextPoem = useCallback(() => {
    if (poems.length <= 1) return;
    setDeck((prev) => {
      const nextCursor = prev.cursor + 1;
      if (nextCursor < prev.order.length) {
        return { order: prev.order, cursor: nextCursor };
      }
      const lastIdx = prev.order[prev.cursor];
      return {
        order: createShuffledOrder(poems.length, lastIdx),
        cursor: 0,
      };
    });
  }, [poems.length]);

  useEffect(() => {
    if (paused || reducedMotion || poems.length <= 1) return;
    const timer = window.setTimeout(nextPoem, AUTO_ROTATE_MS);
    return () => window.clearTimeout(timer);
  }, [paused, reducedMotion, poems.length, deck, nextPoem]);

  const poemIndex = deck.order[deck.cursor] ?? 0;
  const poem = poems[poemIndex];
  if (!poem) return null;

  return (
    <div className="mt-3.5">
      <button
        type="button"
        onClick={nextPoem}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        aria-label="随机切换下一句诗词"
        title="点击随机换一句"
        className="group inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0.5 rounded-sm text-left"
      >
        <span
          key={poem.id}
          aria-live="polite"
          className="poem-fade-in inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5"
        >
          <span className="text-[15px] leading-relaxed tracking-wide text-ink-secondary transition-colors group-hover:text-ink sm:text-[16px]">
            「{poem.text}」
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-ink-muted">
            <span>
              — {poem.author} · {poem.title}
            </span>
            <RotateCcwIcon className="h-3.5 w-3.5 shrink-0 text-ink-muted/70 transition-transform duration-300 group-hover:-rotate-45 group-hover:text-accent" />
          </span>
        </span>
      </button>
    </div>
  );
}

export function SeasonalPoem() {
  const { season, mode } = useTheme();
  const poems = useMemo(() => getPoemsForTheme(season, mode), [season, mode]);
  if (poems.length === 0) return null;
  return <SeasonalPoemDeck key={`${season}-${mode}`} poems={poems} />;
}
