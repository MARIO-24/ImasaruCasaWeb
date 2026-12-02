import React, { useMemo } from 'react';
import { DayPicker, DayProps } from 'react-day-picker';
import { es } from 'date-fns/locale';
import { Booking } from '../../types';
import {
  isPastDate,
  isTodayDate,
  getDayOccupancy,
  getDayOccupancyAriaLabel
} from '../../lib/dates/calendarUtils';
import { CalendarControls } from './CalendarControls';
import { SplitDayCircle } from './SplitDayCircle';
import { addMonths, subMonths } from 'date-fns';

interface AvailabilityCalendarProps {
  currentMonth: Date;
  onMonthChange: (month: Date) => void;
  bookings: Booking[];
}

export const AvailabilityCalendar: React.FC<AvailabilityCalendarProps> = ({
  currentMonth,
  onMonthChange,
  bookings,
}) => {
  const handlePrevMonth = () => {
    onMonthChange(subMonths(currentMonth, 1));
  };

  const handleNextMonth = () => {
    onMonthChange(addMonths(currentMonth, 1));
  };

  const handleResetToday = () => {
    onMonthChange(new Date());
  };

  const calendarComponents = useMemo(() => {
    const CustomPublicDay = ({ day, modifiers, className, style, ...tdProps }: DayProps) => {
      if (modifiers.hidden) {
        return <td className={className} style={style} {...tdProps} />;
      }

      const past = isPastDate(day.date);
      const today = isTodayDate(day.date);
      const occupancy = getDayOccupancy(day.date, bookings);
      const label = getDayOccupancyAriaLabel(day.date, occupancy, past);

      return (
        <td
          {...tdProps}
          className="rdp-day p-0.5 text-center align-middle"
          style={style}
          aria-label={label}
          title={label}
        >
          <div className="flex items-center justify-center">
            <SplitDayCircle
              dayNumber={day.date.getDate()}
              occupancy={occupancy}
              isPast={past}
              isToday={today}
            />
          </div>
        </td>
      );
    };

    return { Day: CustomPublicDay };
  }, [bookings]);

  return (
    <div className="w-full bg-white rounded-3xl border border-sand-200 shadow-sm p-4 sm:p-6 select-none">
      {/* Accessible Header Controls */}
      <CalendarControls
        currentMonth={currentMonth}
        onPrevMonth={handlePrevMonth}
        onNextMonth={handleNextMonth}
        onResetToday={handleResetToday}
        onSelectMonth={onMonthChange}
      />

      {/* DayPicker Component (Read-Only with vertical split circles) */}
      <div className="mt-4 flex justify-center overflow-x-auto py-2">
        <DayPicker
          mode={undefined} // Strictly read-only, non-interactive date picking
          month={currentMonth}
          onMonthChange={onMonthChange}
          locale={es}
          showOutsideDays={false}
          components={calendarComponents}
          className="w-full max-w-md mx-auto"
        />
      </div>
    </div>
  );
};
