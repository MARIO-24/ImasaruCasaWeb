import {
  format,
  isSameDay,
  isBefore,
  startOfDay,
  parseISO,
  startOfMonth
} from 'date-fns';
import { es } from 'date-fns/locale';
import type { Booking, DayAvailabilityMode, DayOccupancy, DayVisualState } from '../../types';

export const SPANISH_LOCALE = es;

const MS_PER_DAY = 86_400_000;
const ACTIVE_BLOCKING_STATUSES = new Set<string>(['booked', 'blocked', 'maintenance']);

/**
 * Checks whether a booking/block status blocks calendar availability.
 * Any cancelled or non-blocking status is safely ignored.
 */
export function isActiveBlockingBooking(booking: Pick<Booking, 'status'>): boolean {
  return ACTIVE_BLOCKING_STATUSES.has(booking.status);
}

/**
 * Normalizes availability mode so legacy bookings without start_availability/end_availability
 * always default to 'full', preserving prior full-day blocking behavior.
 */
export function normalizeAvailabilityMode(mode?: string | null): DayAvailabilityMode {
  return mode === 'partial' ? 'partial' : 'full';
}

/**
 * Checks whether any schedule-affecting field of a booking has changed compared to its
 * persisted state (dates, entry/exit availability mode, or status).
 * Mirrors the early-exit rule of the PostgreSQL overlap trigger so notes-only edits
 * on historical bookings are allowed without relaxing validations on schedule changes.
 */
export function hasBookingScheduleChanged(
  original: Pick<
    Booking,
    'start_date' | 'end_date' | 'start_availability' | 'end_availability' | 'status'
  >,
  candidate: {
    start_date: string;
    end_date: string;
    start_availability?: DayAvailabilityMode | null;
    end_availability?: DayAvailabilityMode | null;
    status: Booking['status'];
  }
): boolean {
  return (
    original.start_date !== candidate.start_date ||
    original.end_date !== candidate.end_date ||
    normalizeAvailabilityMode(original.start_availability) !==
      normalizeAvailabilityMode(candidate.start_availability) ||
    normalizeAvailabilityMode(original.end_availability) !==
      normalizeAvailabilityMode(candidate.end_availability) ||
    original.status !== candidate.status
  );
}

/**
 * Strictly parses a YYYY-MM-DD string into integer day index (UTC days since 1970-01-01).
 * Immune to local timezone offsets and daylight-saving transitions.
 */
export function dateStringToDayIndex(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [yStr, mStr, dStr] = dateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return Math.floor(utcMs / MS_PER_DAY);
}

/**
 * Converts a UTC day index back into a YYYY-MM-DD string.
 */
export function dayIndexToDateString(dayIndex: number): string {
  const d = new Date(dayIndex * MS_PER_DAY);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Converts a local Date object to YYYY-MM-DD string.
 */
export function dateToYmd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes the inclusive half-day slot interval [startSlot, endSlot] for a booking.
 *
 * Each calendar day `d` has two half-day slots:
 *  - `2 * d`     => MAÑANA (left half)
 *  - `2 * d + 1` => TARDE  (right half)
 *
 * Rules:
 *  - Entry FULL:    starts at 2 * startDay     (morning occupied, afternoon occupied)
 *  - Entry PARTIAL: starts at 2 * startDay + 1 (morning free, afternoon occupied)
 *  - Middle days:   both halves occupied
 *  - Exit FULL:     ends at 2 * endDay + 1     (morning occupied, afternoon occupied)
 *  - Exit PARTIAL:  ends at 2 * endDay         (morning occupied, afternoon free)
 */
export function getBookingSlotRange(booking: {
  start_date: string;
  end_date: string;
  start_availability?: DayAvailabilityMode | null;
  end_availability?: DayAvailabilityMode | null;
}): { startSlot: number; endSlot: number } | null {
  const startDay = dateStringToDayIndex(booking.start_date);
  const endDay = dateStringToDayIndex(booking.end_date);

  if (startDay === null || endDay === null || endDay < startDay) {
    return null;
  }

  const startMode = normalizeAvailabilityMode(booking.start_availability);
  const endMode = normalizeAvailabilityMode(booking.end_availability);

  const startSlot = startDay * 2 + (startMode === 'partial' ? 1 : 0);
  const endSlot = endDay * 2 + (endMode === 'partial' ? 0 : 1);

  if (startSlot > endSlot) {
    return null;
  }

  return { startSlot, endSlot };
}

/**
 * Validates booking dates and entry/exit full-or-partial configuration.
 */
export function validateBookingDates(
  startDateStr: string,
  endDateStr: string,
  startAvailability: DayAvailabilityMode = 'full',
  endAvailability: DayAvailabilityMode = 'full'
): { valid: boolean; error?: string } {
  if (!startDateStr || !endDateStr) {
    return { valid: false, error: 'Por favor selecciona las fechas de entrada y salida.' };
  }

  const startDay = dateStringToDayIndex(startDateStr);
  const endDay = dateStringToDayIndex(endDateStr);

  if (startDay === null || endDay === null) {
    return { valid: false, error: 'Las fechas introducidas no son válidas.' };
  }

  if (endDay < startDay) {
    return { valid: false, error: 'La fecha de salida no puede ser anterior a la fecha de entrada.' };
  }

  if (startDay === endDay && startAvailability === 'partial' && endAvailability === 'partial') {
    return {
      valid: false,
      error: 'En una reserva de un solo día, al menos la entrada o la salida debe ser COMPLETA.'
    };
  }

  return { valid: true };
}

/**
 * Calculates morning (left) and afternoon (right) occupancy for a specific date
 * by combining all active bookings and manual blocks covering that date.
 */
export function getDayOccupancy(date: Date | string, bookings: Booking[]): DayOccupancy {
  const dateStr = typeof date === 'string' ? date : dateToYmd(date);
  const dayIdx = dateStringToDayIndex(dateStr);

  if (dayIdx === null) {
    return {
      morningOccupied: false,
      afternoonOccupied: false,
      morningBookings: [],
      afternoonBookings: [],
      allBookings: [],
      visualState: 'free',
    };
  }

  const morningSlot = dayIdx * 2;
  const afternoonSlot = dayIdx * 2 + 1;

  const morningBookings: Booking[] = [];
  const afternoonBookings: Booking[] = [];
  const seenIds = new Set<string>();
  const allBookings: Booking[] = [];

  for (const b of bookings) {
    if (!isActiveBlockingBooking(b)) continue;
    const range = getBookingSlotRange(b);
    if (!range) continue;

    const coversMorning = morningSlot >= range.startSlot && morningSlot <= range.endSlot;
    const coversAfternoon = afternoonSlot >= range.startSlot && afternoonSlot <= range.endSlot;

    if (coversMorning) morningBookings.push(b);
    if (coversAfternoon) afternoonBookings.push(b);

    if ((coversMorning || coversAfternoon) && !seenIds.has(b.id)) {
      seenIds.add(b.id);
      allBookings.push(b);
    }
  }

  const morningOccupied = morningBookings.length > 0;
  const afternoonOccupied = afternoonBookings.length > 0;

  let visualState: DayVisualState = 'free';
  if (morningOccupied && afternoonOccupied) {
    visualState = 'busy';
  } else if (!morningOccupied && afternoonOccupied) {
    visualState = 'morning_free_afternoon_busy';
  } else if (morningOccupied && !afternoonOccupied) {
    visualState = 'morning_busy_afternoon_free';
  }

  return {
    morningOccupied,
    afternoonOccupied,
    morningBookings,
    afternoonBookings,
    allBookings,
    visualState,
  };
}

/**
 * Returns a concise accessible Spanish description of a date's availability state.
 */
export function getDayOccupancyAriaLabel(
  date: Date,
  occupancy: DayOccupancy,
  isPast = false
): string {
  const formatted = formatDisplayDate(date);
  if (isPast) return `${formatted}: Día pasado`;

  switch (occupancy.visualState) {
    case 'free':
      return `${formatted}: Disponible todo el día`;
    case 'morning_free_afternoon_busy':
      return `${formatted}: Mañana disponible, tarde ocupada`;
    case 'morning_busy_afternoon_free':
      return `${formatted}: Mañana ocupada, tarde disponible`;
    case 'busy':
      return `${formatted}: Ocupado todo el día`;
  }
}

/**
 * Checks if a date falls strictly before today (past day)
 */
export function isPastDate(date: Date): boolean {
  const today = startOfDay(new Date());
  return isBefore(startOfDay(date), today);
}

/**
 * Checks if a date is today
 */
export function isTodayDate(date: Date): boolean {
  return isSameDay(date, new Date());
}

/**
 * Checks if a date has at least one occupied half (morning or afternoon).
 * Retained for backward compatibility with existing callers.
 */
export function isDateBooked(date: Date, bookings: Booking[]): boolean {
  const occ = getDayOccupancy(date, bookings);
  return occ.morningOccupied || occ.afternoonOccupied;
}

/**
 * Format a month and year in Spanish (e.g. "Septiembre 2026")
 */
export function formatMonthYear(date: Date): string {
  const str = format(date, 'MMMM yyyy', { locale: es });
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Checks if the given month is the current calendar month or before
 */
export function isCurrentOrPastMonth(month: Date): boolean {
  const currentMonthStart = startOfMonth(new Date());
  const targetMonthStart = startOfMonth(month);
  return isBefore(targetMonthStart, currentMonthStart) || isSameDay(targetMonthStart, currentMonthStart);
}

/**
 * Generates an open-ended dynamic array of years from current year onward
 */
export function getAvailableYears(fromYear?: number, count = 5): number[] {
  const baseYear = fromYear ?? new Date().getFullYear();
  return Array.from({ length: count }, (_, i) => baseYear + i);
}

/**
 * Month names list in Spanish
 */
export const SPANISH_MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

export interface OverlapCheckResult {
  hasConflict: boolean;
  conflictingBooking?: Booking;
  conflictDetails?: string;
  invalidReason?: string;
}

/**
 * Checks if a proposed booking interval (with start/end full or partial modes)
 * overlaps in any half-day slot (morning or afternoon) with any active existing booking.
 *
 * Compatible consecutive bookings sharing a date (e.g., Booking A ends PARTIAL -> morning occupied,
 * Booking B starts PARTIAL -> afternoon occupied) do NOT overlap.
 *
 * Can optionally exclude a specific booking ID (essential when editing an existing booking).
 */
export function checkBookingOverlap(
  startDateStr: string,
  endDateStr: string,
  bookings: Booking[],
  excludeBookingId?: string,
  startAvailability: DayAvailabilityMode = 'full',
  endAvailability: DayAvailabilityMode = 'full'
): OverlapCheckResult {
  const validation = validateBookingDates(startDateStr, endDateStr, startAvailability, endAvailability);
  if (!validation.valid) {
    return {
      hasConflict: true,
      invalidReason: validation.error,
      conflictDetails: validation.error,
    };
  }

  const newRange = getBookingSlotRange({
    start_date: startDateStr,
    end_date: endDateStr,
    start_availability: startAvailability,
    end_availability: endAvailability,
  });

  if (!newRange) {
    const msg = 'El rango de fechas seleccionado no es válido.';
    return { hasConflict: true, invalidReason: msg, conflictDetails: msg };
  }

  for (const b of bookings) {
    if (excludeBookingId && b.id === excludeBookingId) continue;
    if (!isActiveBlockingBooking(b)) continue;

    const existingRange = getBookingSlotRange(b);
    if (!existingRange) continue;

    if (newRange.startSlot <= existingRange.endSlot && newRange.endSlot >= existingRange.startSlot) {
      const ovStart = Math.max(newRange.startSlot, existingRange.startSlot);
      const ovEnd = Math.min(newRange.endSlot, existingRange.endSlot);
      const conflictDateStr = dayIndexToDateString(Math.floor(ovStart / 2));
      const existingLabel = `${formatShortDate(b.start_date)} - ${formatShortDate(b.end_date)}`;

      let conflictDetails: string;
      if (ovStart === ovEnd) {
        const halfLabel = ovStart % 2 === 0 ? 'mañana' : 'tarde';
        conflictDetails = `Conflicto en la ${halfLabel} del ${formatShortDate(conflictDateStr)}: esa franja ya está ocupada por otra reserva (${existingLabel}).`;
      } else {
        conflictDetails = `Las fechas seleccionadas se solapan con otra reserva existente (${existingLabel}).`;
      }

      return {
        hasConflict: true,
        conflictingBooking: b,
        conflictDetails,
      };
    }
  }

  return { hasConflict: false };
}

/**
 * Shared availability checker for public or admin date range validation.
 * Guarantees public and admin use the exact same half-day rules.
 */
export function isDateRangeAvailable(
  startDateStr: string,
  endDateStr: string,
  bookings: Booking[],
  startAvailability: DayAvailabilityMode = 'full',
  endAvailability: DayAvailabilityMode = 'full'
): { available: boolean; reason?: string; conflictingBooking?: Booking } {
  const result = checkBookingOverlap(
    startDateStr,
    endDateStr,
    bookings,
    undefined,
    startAvailability,
    endAvailability
  );

  if (result.hasConflict) {
    return {
      available: false,
      reason: result.conflictDetails || result.invalidReason,
      conflictingBooking: result.conflictingBooking,
    };
  }

  return { available: true };
}

/**
 * Formats a date string or Date object into human-readable Spanish (e.g. "15 de mayo, 2026")
 */
export function formatDisplayDate(dateInput: string | Date): string {
  try {
    const d = typeof dateInput === 'string' ? parseISO(dateInput) : dateInput;
    return format(d, "d 'de' MMMM, yyyy", { locale: es });
  } catch {
    return String(dateInput);
  }
}

/**
 * Formats a date string or Date object into short Spanish (e.g. "15 may 2026")
 */
export function formatShortDate(dateInput: string | Date): string {
  try {
    const d = typeof dateInput === 'string' ? parseISO(dateInput) : dateInput;
    return format(d, 'd MMM yyyy', { locale: es });
  } catch {
    return String(dateInput);
  }
}
