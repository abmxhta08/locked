import { Dumbbell, HeartPulse, Moon, StretchHorizontal, Trophy } from 'lucide-react';
import type { SessionKind } from '../lib/types';
import { cn } from '../lib/utils';

export function SessionIcon({ kind, className }: { kind: SessionKind; className?: string }) {
  const map = {
    strength: [Dumbbell, 'text-accent bg-accent/15'],
    cardio: [HeartPulse, 'text-cardio bg-cardio/15'],
    mobility: [StretchHorizontal, 'text-protein bg-protein/15'],
    rest: [Moon, 'text-muted bg-surface'],
    sport: [Trophy, 'text-carbs bg-carbs/15'],
  } as const;
  const [Icon, cls] = map[kind] || map.strength;
  return (
    <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', cls, className)}>
      <Icon className="size-5" />
    </div>
  );
}

