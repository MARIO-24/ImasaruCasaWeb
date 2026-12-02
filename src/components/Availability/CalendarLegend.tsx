import React from 'react';

interface CalendarLegendProps {
  showPast?: boolean;
}

export const CalendarLegend: React.FC<CalendarLegendProps> = ({ showPast = true }) => {
  return (
    <div className="py-3 px-4 sm:px-5 rounded-2xl bg-sand-100/80 border border-sand-200 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm font-medium text-timber-800">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="w-3.5 h-3.5 rounded-full bg-emerald-300 flex-shrink-0"
        />
        <span>Disponible</span>
      </div>

      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="w-3.5 h-3.5 rounded-full bg-rose-300 flex-shrink-0"
        />
        <span>Ocupado</span>
      </div>

      {showPast && (
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="w-3.5 h-3.5 rounded-full bg-sand-300 flex-shrink-0"
          />
          <span>Día pasado</span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="w-3.5 h-3.5 rounded-full bg-white ring-2 ring-amber-500 flex-shrink-0"
        />
        <span>Hoy</span>
      </div>
    </div>
  );
};
