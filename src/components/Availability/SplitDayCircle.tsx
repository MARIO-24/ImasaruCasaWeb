import React from 'react';
import { DayOccupancy, DayVisualState } from '../../types';

interface MiniSplitCircleProps {
  visualState: DayVisualState;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Compact circular swatch for legends and form controls.
 * - Fully free / fully busy: uniform solid circle with NO vertical divider.
 * - Partial day: split vertically (left = morning, right = afternoon).
 */
export const MiniSplitCircle: React.FC<MiniSplitCircleProps> = ({
  visualState,
  size = 'sm',
  className = '',
}) => {
  const morningBusy =
    visualState === 'busy' || visualState === 'morning_busy_afternoon_free';
  const afternoonBusy =
    visualState === 'busy' || visualState === 'morning_free_afternoon_busy';
  const isSplit = morningBusy !== afternoonBusy;

  const sizeClasses = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  if (!isSplit) {
    return (
      <span
        aria-hidden="true"
        className={`inline-block shrink-0 aspect-square rounded-full ${sizeClasses} ${
          morningBusy ? 'bg-rose-400' : 'bg-emerald-400'
        } ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 aspect-square rounded-full overflow-hidden ${sizeClasses} ${className}`}
    >
      <span
        className={`w-1/2 h-full ${morningBusy ? 'bg-rose-400' : 'bg-emerald-400'}`}
      />
      <span
        className={`w-1/2 h-full ${afternoonBusy ? 'bg-rose-400' : 'bg-emerald-400'}`}
      />
      <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-white pointer-events-none" />
    </span>
  );
};

interface SplitDayCircleProps {
  dayNumber: number;
  occupancy: DayOccupancy;
  isPast?: boolean;
  isToday?: boolean;
  isSelected?: boolean;
  interactive?: boolean;
}

/**
 * Circular calendar day cell shared by the public and admin calendars:
 *  - Free (morning & afternoon available): uniform green circle, NO divider or border.
 *  - Busy (morning & afternoon occupied): uniform red circle, NO divider or border.
 *  - Partial (morning/afternoon differ): vertically split circle with clean center seam.
 *
 * Uses fixed aspect-square dimensions so circles never distort on mobile or desktop.
 */
export const SplitDayCircle: React.FC<SplitDayCircleProps> = ({
  dayNumber,
  occupancy,
  isPast = false,
  isToday = false,
  isSelected = false,
  interactive = false,
}) => {
  const { morningOccupied, afternoonOccupied } = occupancy;
  const isSplit = morningOccupied !== afternoonOccupied;

  const ringClass = isSelected
    ? 'ring-2 ring-terracotta-600 ring-offset-2'
    : isToday
    ? 'ring-2 ring-amber-500 ring-offset-2'
    : '';

  if (isPast) {
    return (
      <span
        className={`relative inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 aspect-square rounded-full bg-sand-200/75 text-timber-500 text-xs sm:text-sm font-medium select-none opacity-80 ${ringClass}`}
      >
        <span className="relative z-10 leading-none">{dayNumber}</span>
      </span>
    );
  }

  const hoverClass = interactive
    ? 'transition-transform duration-150 group-hover:scale-105 group-hover:shadow-md'
    : '';

  // Uniform full-day circle (NO border, NO center divider)
  if (!isSplit) {
    const solidBg = morningOccupied ? 'bg-rose-300' : 'bg-emerald-300';
    return (
      <span
        className={`relative inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 aspect-square rounded-full select-none transition-colors ${solidBg} ${ringClass} ${hoverClass}`}
      >
        <span className="relative z-10 text-xs sm:text-sm font-bold text-timber-950 leading-none">
          {dayNumber}
        </span>
      </span>
    );
  }

  // Split half-day circle (left = morning, right = afternoon)
  return (
    <span
      className={`relative inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 aspect-square rounded-full overflow-hidden select-none ${ringClass} ${hoverClass}`}
    >
      {/* Left half: MAÑANA */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-1/2 transition-colors ${
          morningOccupied ? 'bg-rose-300' : 'bg-emerald-300'
        }`}
      />

      {/* Right half: TARDE */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 right-0 w-1/2 transition-colors ${
          afternoonOccupied ? 'bg-rose-300' : 'bg-emerald-300'
        }`}
      />

      {/* Clean center vertical divider (shown ONLY on partial days) */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-white pointer-events-none"
      />

      {/* High-contrast day number */}
      <span className="relative z-10 text-xs sm:text-sm font-bold text-timber-950 leading-none drop-shadow-[0_1px_1px_rgba(255,255,255,0.65)]">
        {dayNumber}
      </span>
    </span>
  );
};
