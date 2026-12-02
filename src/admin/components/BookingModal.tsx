import React, { useState, useEffect, useMemo } from 'react';
import { X, Calendar, AlertCircle, Save, Loader2, LogIn, LogOut } from 'lucide-react';
import { Booking, BookingInput, DayAvailabilityMode } from '../../types';
import {
  checkBookingOverlap,
  dateToYmd,
  hasBookingScheduleChanged,
  normalizeAvailabilityMode,
  validateBookingDates
} from '../../lib/dates/calendarUtils';
import { MiniSplitCircle } from '../../components/Availability/SplitDayCircle';

export interface BookingModalProps {
  isOpen: boolean;
  initialBooking?: Booking | null;
  initialStartDate?: string;
  initialEndDate?: string;
  initialStartAvailability?: DayAvailabilityMode;
  initialEndAvailability?: DayAvailabilityMode;
  existingBookings: Booking[];
  onSave: (booking: BookingInput, id?: string) => Promise<boolean>;
  onClose: () => void;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  isOpen,
  initialBooking,
  initialStartDate,
  initialEndDate,
  initialStartAvailability,
  initialEndAvailability,
  existingBookings,
  onSave,
  onClose,
}) => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startAvailability, setStartAvailability] = useState<DayAvailabilityMode>('full');
  const [endAvailability, setEndAvailability] = useState<DayAvailabilityMode>('full');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sync state when modal opens or initialBooking changes
  useEffect(() => {
    if (!isOpen) return;

    if (initialBooking) {
      setStartDate(initialBooking.start_date);
      setEndDate(initialBooking.end_date);
      setStartAvailability(normalizeAvailabilityMode(initialBooking.start_availability));
      setEndAvailability(normalizeAvailabilityMode(initialBooking.end_availability));
      setNotes(initialBooking.notes || '');
    } else {
      const today = dateToYmd(new Date());
      setStartDate(initialStartDate || today);
      setEndDate(initialEndDate || initialStartDate || today);
      setStartAvailability(initialStartAvailability || 'full');
      setEndAvailability(initialEndAvailability || 'full');
      setNotes('');
    }
    setErrorMessage(null);
  }, [
    isOpen,
    initialBooking,
    initialStartDate,
    initialEndDate,
    initialStartAvailability,
    initialEndAvailability,
  ]);

  // Determine if editing an existing booking without changing dates, availability or status (notes-only edit)
  const isScheduleUnchanged = useMemo(() => {
    if (!initialBooking) return false;
    return !hasBookingScheduleChanged(initialBooking, {
      start_date: startDate,
      end_date: endDate,
      start_availability: startAvailability,
      end_availability: endAvailability,
      status: initialBooking.status,
    });
  }, [initialBooking, startDate, endDate, startAvailability, endAvailability]);

  // Live validation for dates & half-day overlaps
  const availabilityCheck = useMemo(() => {
    if (!startDate || !endDate || isScheduleUnchanged) {
      return { hasConflict: false, conflictDetails: undefined, invalidReason: undefined };
    }
    return checkBookingOverlap(
      startDate,
      endDate,
      existingBookings,
      initialBooking?.id,
      startAvailability,
      endAvailability
    );
  }, [
    startDate,
    endDate,
    startAvailability,
    endAvailability,
    existingBookings,
    initialBooking,
    isScheduleUnchanged,
  ]);

  // Handle ESC key to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const isManualBlock =
    initialBooking?.status === 'blocked' || initialBooking?.status === 'maintenance';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const validation = validateBookingDates(
      startDate,
      endDate,
      startAvailability,
      endAvailability
    );
    if (!validation.valid) {
      setErrorMessage(validation.error || 'Por favor revisa las fechas seleccionadas.');
      return;
    }

    if (!isScheduleUnchanged) {
      const overlap = checkBookingOverlap(
        startDate,
        endDate,
        existingBookings,
        initialBooking?.id,
        startAvailability,
        endAvailability
      );
      if (overlap.hasConflict) {
        setErrorMessage(
          overlap.conflictDetails ||
            'No se puede guardar: existe un solapamiento con otra reserva en esas franjas.'
        );
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const payload: BookingInput = {
        start_date: startDate,
        end_date: endDate,
        // Preserve existing status (e.g. manual 'blocked' or 'maintenance') when editing
        status: initialBooking?.status ?? 'booked',
        start_availability: startAvailability,
        end_availability: endAvailability,
        notes: notes.trim() || undefined,
      };

      const success = await onSave(payload, initialBooking?.id);
      if (success) {
        onClose();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error al guardar la reserva.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 relative shadow-2xl border border-sand-200 my-8">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="absolute top-5 right-5 p-2 rounded-full text-timber-400 hover:text-timber-900 hover:bg-sand-100 transition-colors"
          aria-label="Cerrar ventana"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Title */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-terracotta-100 text-terracotta-700 flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-serif text-xl sm:text-2xl font-bold text-timber-950">
              {initialBooking
                ? isManualBlock
                  ? 'Editar Bloqueo Manual'
                  : 'Editar Reserva'
                : 'Nueva Reserva'}
            </h3>
            <p className="text-xs text-timber-500">
              {initialBooking
                ? 'Modifica las fechas, el tipo de entrada/salida o las notas'
                : 'Elige las fechas y marca si la entrada y la salida son completas o parciales'}
            </p>
          </div>
        </div>

        {/* Submission Error notification */}
        {errorMessage && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Live Overlap / Invalid Range Blocker */}
        {availabilityCheck.hasConflict && availabilityCheck.conflictDetails && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs sm:text-sm flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">No disponible en esas franjas</p>
              <p className="mt-0.5">{availabilityCheck.conflictDetails}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Entry & Exit Distinct Blocks */}
          <div className="space-y-3">
            {/* BLOQUE 1: ENTRADA */}
            <div className="p-4 rounded-2xl bg-sand-50/90 border border-sand-200/90 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-sand-200/70">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <LogIn className="w-3.5 h-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-wider text-timber-900">
                    Entrada
                  </span>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-timber-600">
                  <MiniSplitCircle
                    visualState={
                      startAvailability === 'full'
                        ? 'busy'
                        : 'morning_free_afternoon_busy'
                    }
                  />
                  <span>
                    {startAvailability === 'full' ? 'Día completo' : 'Entrada parcial'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label
                    htmlFor="startDateInput"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-timber-600 mb-1"
                  >
                    Fecha de entrada
                  </label>
                  <input
                    id="startDateInput"
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-[42px] px-3 rounded-xl border border-sand-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-terracotta-500 font-medium text-timber-900"
                  />
                </div>

                <div>
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-timber-600 mb-1">
                    Disponibilidad
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Disponibilidad del día de entrada"
                    className="grid grid-cols-2 gap-1 h-[42px] bg-sand-200/80 p-1 rounded-xl"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={startAvailability === 'full'}
                      onClick={() => setStartAvailability('full')}
                      className={`flex items-center justify-center rounded-lg text-xs font-bold tracking-wide transition-all ${
                        startAvailability === 'full'
                          ? 'bg-timber-900 text-white shadow-sm'
                          : 'text-timber-700 hover:bg-white/70 hover:text-timber-950'
                      }`}
                    >
                      COMPLETO
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={startAvailability === 'partial'}
                      onClick={() => setStartAvailability('partial')}
                      className={`flex items-center justify-center rounded-lg text-xs font-bold tracking-wide transition-all ${
                        startAvailability === 'partial'
                          ? 'bg-terracotta-600 text-white shadow-sm'
                          : 'text-timber-700 hover:bg-white/70 hover:text-timber-950'
                      }`}
                    >
                      PARCIAL
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* BLOQUE 2: SALIDA */}
            <div className="p-4 rounded-2xl bg-sand-50/90 border border-sand-200/90 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-sand-200/70">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
                    <LogOut className="w-3.5 h-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-wider text-timber-900">
                    Salida
                  </span>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-timber-600">
                  <MiniSplitCircle
                    visualState={
                      endAvailability === 'full'
                        ? 'busy'
                        : 'morning_busy_afternoon_free'
                    }
                  />
                  <span>
                    {endAvailability === 'full' ? 'Día completo' : 'Salida parcial'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label
                    htmlFor="endDateInput"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-timber-600 mb-1"
                  >
                    Fecha de salida
                  </label>
                  <input
                    id="endDateInput"
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-[42px] px-3 rounded-xl border border-sand-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-terracotta-500 font-medium text-timber-900"
                  />
                </div>

                <div>
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-timber-600 mb-1">
                    Disponibilidad
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Disponibilidad del día de salida"
                    className="grid grid-cols-2 gap-1 h-[42px] bg-sand-200/80 p-1 rounded-xl"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={endAvailability === 'full'}
                      onClick={() => setEndAvailability('full')}
                      className={`flex items-center justify-center rounded-lg text-xs font-bold tracking-wide transition-all ${
                        endAvailability === 'full'
                          ? 'bg-timber-900 text-white shadow-sm'
                          : 'text-timber-700 hover:bg-white/70 hover:text-timber-950'
                      }`}
                    >
                      COMPLETO
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={endAvailability === 'partial'}
                      onClick={() => setEndAvailability('partial')}
                      className={`flex items-center justify-center rounded-lg text-xs font-bold tracking-wide transition-all ${
                        endAvailability === 'partial'
                          ? 'bg-terracotta-600 text-white shadow-sm'
                          : 'text-timber-700 hover:bg-white/70 hover:text-timber-950'
                      }`}
                    >
                      PARCIAL
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Notes / Details */}
          <div>
            <label
              htmlFor="notesInput"
              className="block text-xs font-bold uppercase tracking-wider text-timber-700 mb-1.5"
            >
              Notas de la Reserva (Uso Privado)
            </label>
            <textarea
              id="notesInput"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej.: Huésped: Carlos Gómez. Tel: 600 00 00 00. 4 adultos + 2 niños..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-sand-300 text-xs sm:text-sm bg-sand-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-terracotta-500 text-timber-900 placeholder:text-timber-400 resize-none leading-relaxed"
            />
            <p className="text-[11px] text-timber-500 mt-1">
              Las notas son privadas para la gestión y nunca se muestran en la web pública.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="pt-4 border-t border-sand-200 flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-sand-300 text-timber-700 hover:bg-sand-100 text-xs sm:text-sm font-semibold transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || availabilityCheck.hasConflict}
              className="px-5 py-2.5 rounded-xl bg-timber-900 hover:bg-terracotta-600 text-white text-xs sm:text-sm font-semibold shadow-md inline-flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Guardando...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{initialBooking ? 'Actualizar Reserva' : 'Guardar Reserva'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
