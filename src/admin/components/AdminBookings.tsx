import React, { useState, useMemo, useCallback } from 'react';
import {
  Calendar as CalendarIcon,
  List,
  Plus,
  Search,
  Edit3,
  Trash2,
  BedDouble,
  CalendarRange,
  Lock,
  Wrench,
  X
} from 'lucide-react';
import { DayPicker, DayButtonProps } from 'react-day-picker';
import { es } from 'date-fns/locale';
import {
  startOfDay,
  parseISO,
  addMonths,
  subMonths,
  format,
  addDays,
  subDays,
  differenceInCalendarDays,
  startOfMonth,
  endOfMonth
} from 'date-fns';
import { Booking, BookingInput, DayAvailabilityMode } from '../../types';
import {
  isTodayDate,
  formatDisplayDate,
  formatShortDate,
  getDayOccupancy,
  getDayOccupancyAriaLabel,
  normalizeAvailabilityMode,
  dateToYmd
} from '../../lib/dates/calendarUtils';
import { CalendarControls } from '../../components/Availability/CalendarControls';
import { CalendarLegend } from '../../components/Availability/CalendarLegend';
import { SplitDayCircle, MiniSplitCircle } from '../../components/Availability/SplitDayCircle';
import { BookingModal } from './BookingModal';
import { ConfirmModal } from './ConfirmModal';

interface AdminBookingsProps {
  bookings: Booking[];
  onSaveBooking: (booking: BookingInput, existingId?: string) => Promise<{ success: boolean; error: Error | null }>;
  onDeleteBooking: (id: string) => Promise<{ success: boolean; error: Error | null }>;
  loading?: boolean;
}

interface PrefillBookingData {
  start_date?: string;
  end_date?: string;
  start_availability?: DayAvailabilityMode;
  end_availability?: DayAvailabilityMode;
}

export const AdminBookings: React.FC<AdminBookingsProps> = ({
  bookings,
  onSaveBooking,
  onDeleteBooking,
  loading = false,
}) => {
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'past'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Selected day detail panel (used when a day is partially occupied or shared by 2 bookings)
  const [selectedDayStr, setSelectedDayStr] = useState<string | null>(null);

  // Modals state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [prefillData, setPrefillData] = useState<PrefillBookingData | undefined>(undefined);

  const [deletingBooking, setDeletingBooking] = useState<Booking | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const todayStr = useMemo(() => dateToYmd(new Date()), []);

  // Handlers for month navigation
  const handlePrevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));
  const handleNextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));
  const handleResetToday = () => setCurrentMonth(new Date());

  // Day click handler on the admin calendar
  const handleDayClick = useCallback(
    (date: Date) => {
      const dateStr = dateToYmd(date);
      const occ = getDayOccupancy(dateStr, bookings);

      // 1. Completely free day -> open modal directly to create new booking
      if (occ.allBookings.length === 0) {
        setSelectedDayStr(null);
        const start = format(date, 'yyyy-MM-dd');
        const end = format(addDays(date, 2), 'yyyy-MM-dd');
        setEditingBooking(null);
        setPrefillData({
          start_date: start,
          end_date: end,
          start_availability: 'full',
          end_availability: 'full',
        });
        setIsModalOpen(true);
        return;
      }

      // 2. Completely occupied by a single booking -> open modal directly to edit it
      if (occ.visualState === 'busy' && occ.allBookings.length === 1) {
        setSelectedDayStr(null);
        setEditingBooking(occ.allBookings[0]);
        setPrefillData(undefined);
        setIsModalOpen(true);
        return;
      }

      // 3. Partially occupied day OR shared by 2 consecutive bookings -> show inline day actions
      setSelectedDayStr((prev) => (prev === dateStr ? null : dateStr));
    },
    [bookings]
  );

  // Custom DayButton rendering split vertical circles
  const calendarComponents = useMemo(() => {
    const CustomAdminDayButton = ({ day, modifiers, className, style, onClick, ...buttonProps }: DayButtonProps) => {
      const dateStr = dateToYmd(day.date);
      const today = isTodayDate(day.date);
      const occupancy = getDayOccupancy(dateStr, bookings);
      const label = getDayOccupancyAriaLabel(day.date, occupancy, false);
      const isSelected = selectedDayStr === dateStr;

      return (
        <button
          {...buttonProps}
          type="button"
          className="rdp-day_button group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta-500 rounded-full"
          style={style}
          aria-label={label}
          title={label}
          onClick={(e) => {
            onClick?.(e);
            handleDayClick(day.date);
          }}
        >
          <SplitDayCircle
            dayNumber={day.date.getDate()}
            occupancy={occupancy}
            isPast={false}
            isToday={today}
            isSelected={isSelected}
            interactive={true}
          />
        </button>
      );
    };

    return { DayButton: CustomAdminDayButton };
  }, [bookings, selectedDayStr, handleDayClick]);

  // Selected day occupancy details (for partially occupied or shared dates)
  const selectedDayInfo = useMemo(() => {
    if (!selectedDayStr) return null;
    const occ = getDayOccupancy(selectedDayStr, bookings);
    return { dateStr: selectedDayStr, occupancy: occ };
  }, [selectedDayStr, bookings]);

  // Bookings occurring in the currently viewed month
  const currentMonthBookings = useMemo(() => {
    const mStart = startOfMonth(currentMonth);
    const mEnd = endOfMonth(currentMonth);

    return bookings
      .filter((b) => {
        try {
          const bStart = startOfDay(parseISO(b.start_date));
          const bEnd = startOfDay(parseISO(b.end_date));
          return bStart <= mEnd && bEnd >= mStart;
        } catch {
          return false;
        }
      })
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
  }, [bookings, currentMonth]);

  // Filtering for List View
  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (filter === 'upcoming' && b.end_date < todayStr) return false;
      if (filter === 'past' && b.end_date >= todayStr) return false;

      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const matchesNotes = b.notes?.toLowerCase().includes(query) ?? false;
        const matchesStart = b.start_date.includes(query);
        const matchesEnd = b.end_date.includes(query);
        return matchesNotes || matchesStart || matchesEnd;
      }

      return true;
    });
  }, [bookings, filter, searchTerm, todayStr]);

  // Status badge helper: distinguishes real bookings vs manual blocks vs maintenance
  const renderBadge = (status?: Booking['status']) => {
    if (status === 'blocked') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-200">
          <Lock className="w-3.5 h-3.5 text-amber-700" />
          <span>Bloqueo manual</span>
        </span>
      );
    }
    if (status === 'maintenance') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-200">
          <Wrench className="w-3.5 h-3.5 text-slate-600" />
          <span>Mantenimiento</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
        <BedDouble className="w-3.5 h-3.5 text-rose-600" />
        <span>Reservado</span>
      </span>
    );
  };

  // Partial entry / exit summary pills
  const renderPartialIndicators = (booking: Booking) => {
    const startPartial = normalizeAvailabilityMode(booking.start_availability) === 'partial';
    const endPartial = normalizeAvailabilityMode(booking.end_availability) === 'partial';

    if (!startPartial && !endPartial) return null;

    return (
      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
        {startPartial && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-timber-800 border border-emerald-200 text-[10px] font-semibold">
            <MiniSplitCircle visualState="morning_free_afternoon_busy" className="w-3 h-3" />
            <span>Entrada parcial</span>
          </span>
        )}
        {endPartial && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-timber-800 border border-emerald-200 text-[10px] font-semibold">
            <MiniSplitCircle visualState="morning_busy_afternoon_free" className="w-3 h-3" />
            <span>Salida parcial</span>
          </span>
        )}
      </div>
    );
  };

  // Calculate nights
  const getNightsCount = (startDate: string, endDate: string) => {
    try {
      const nights = differenceInCalendarDays(parseISO(endDate), parseISO(startDate));
      return nights > 0 ? `${nights} ${nights === 1 ? 'noche' : 'noches'}` : 'Mismo día';
    } catch {
      return '';
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBooking) return;
    setIsDeleting(true);
    await onDeleteBooking(deletingBooking.id);
    setIsDeleting(false);
    setDeletingBooking(null);
    setSelectedDayStr(null);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Header & Actions Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-sand-200 shadow-sm">
        <div>
          <h2 className="text-xl sm:text-2xl font-serif font-bold text-timber-950">
            Gestión de Reservas
          </h2>
          <p className="text-xs sm:text-sm text-timber-500 mt-0.5">
            Consulta el calendario interactivo y gestiona días completos o parciales de la casa
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* View Toggle Tabs */}
          <div className="flex items-center bg-sand-100 p-1 rounded-2xl border border-sand-200">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                viewMode === 'calendar'
                  ? 'bg-white text-timber-950 shadow-sm'
                  : 'text-timber-600 hover:text-timber-950'
              }`}
            >
              <CalendarIcon className="w-4 h-4 text-terracotta-600" />
              <span>Calendario</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                viewMode === 'list'
                  ? 'bg-white text-timber-950 shadow-sm'
                  : 'text-timber-600 hover:text-timber-950'
              }`}
            >
              <List className="w-4 h-4 text-terracotta-600" />
              <span>Lista ({bookings.length})</span>
            </button>
          </div>

          {/* New Booking Button */}
          <button
            type="button"
            onClick={() => {
              setEditingBooking(null);
              setPrefillData(undefined);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-terracotta-600 hover:bg-terracotta-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva reserva</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. CALENDAR VIEW */}
      {/* ========================================================================= */}
      {viewMode === 'calendar' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-sand-200 shadow-sm p-4 sm:p-6">
            {/* Calendar Controls */}
            <CalendarControls
              currentMonth={currentMonth}
              onPrevMonth={handlePrevMonth}
              onNextMonth={handleNextMonth}
              onResetToday={handleResetToday}
              onSelectMonth={setCurrentMonth}
              allowPastMonths={true}
              infoText="Haz clic en cualquier día para crear o modificar una reserva"
            />

            {/* Interactive DayPicker with vertical split circles */}
            <div className="mt-4 flex justify-center overflow-x-auto py-2">
              <DayPicker
                mode="single"
                month={currentMonth}
                onMonthChange={setCurrentMonth}
                locale={es}
                showOutsideDays={false}
                components={calendarComponents}
                className="w-full max-w-lg mx-auto"
              />
            </div>

            {/* Selected Day Actions Panel (for partially available or shared dates) */}
            {selectedDayInfo && (
              <div className="mt-4 p-4 sm:p-5 rounded-2xl bg-sand-50 border border-sand-300 space-y-3 animate-fadeIn">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <MiniSplitCircle visualState={selectedDayInfo.occupancy.visualState} size="md" />
                    <div>
                      <h4 className="font-serif text-base font-bold text-timber-950">
                        {formatDisplayDate(selectedDayInfo.dateStr)}
                      </h4>
                      <p className="text-xs text-timber-600">
                        Mañana:{' '}
                        <strong className={selectedDayInfo.occupancy.morningOccupied ? 'text-rose-700' : 'text-emerald-700'}>
                          {selectedDayInfo.occupancy.morningOccupied ? 'Ocupada' : 'Disponible'}
                        </strong>
                        {' · '}
                        Tarde:{' '}
                        <strong className={selectedDayInfo.occupancy.afternoonOccupied ? 'text-rose-700' : 'text-emerald-700'}>
                          {selectedDayInfo.occupancy.afternoonOccupied ? 'Ocupada' : 'Disponible'}
                        </strong>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDayStr(null)}
                    className="p-1.5 rounded-lg text-timber-500 hover:text-timber-900 hover:bg-sand-200/70 transition-colors"
                    aria-label="Cerrar detalle del día"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Bookings sharing or partially occupying this day */}
                <div className="space-y-2">
                  {selectedDayInfo.occupancy.allBookings.map((b) => {
                    const inMorning = selectedDayInfo.occupancy.morningBookings.some((m) => m.id === b.id);
                    const inAfternoon = selectedDayInfo.occupancy.afternoonBookings.some((a) => a.id === b.id);
                    const slotTag =
                      inMorning && inAfternoon
                        ? 'Día completo'
                        : inMorning
                        ? 'Mañana'
                        : 'Tarde';

                    return (
                      <div
                        key={b.id}
                        className="p-3 rounded-xl bg-white border border-sand-200 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            {renderBadge(b.status)}
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sand-100 text-timber-800 border border-sand-200">
                              Ocupa: {slotTag}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm font-bold text-timber-950">
                            {formatShortDate(b.start_date)} → {formatShortDate(b.end_date)}
                          </p>
                          {b.notes && (
                            <p className="text-xs text-timber-600 truncate italic mt-0.5">
                              "{b.notes}"
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBooking(b);
                              setPrefillData(undefined);
                              setIsModalOpen(true);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-sand-100 hover:bg-sand-200 text-timber-900 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingBooking(b)}
                            className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 transition-colors"
                            title="Eliminar"
                            aria-label="Eliminar reserva"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 1-click button to chain a consecutive booking on the available half */}
                {!selectedDayInfo.occupancy.afternoonOccupied && (
                  <button
                    type="button"
                    onClick={() => {
                      const start = selectedDayInfo.dateStr;
                      const end = format(addDays(parseISO(start), 2), 'yyyy-MM-dd');
                      setEditingBooking(null);
                      setPrefillData({
                        start_date: start,
                        end_date: end,
                        start_availability: 'partial',
                        end_availability: 'full',
                      });
                      setIsModalOpen(true);
                    }}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      Nueva reserva desde el {formatShortDate(selectedDayInfo.dateStr)} (Entrada PARCIAL)
                    </span>
                  </button>
                )}

                {!selectedDayInfo.occupancy.morningOccupied && (
                  <button
                    type="button"
                    onClick={() => {
                      const end = selectedDayInfo.dateStr;
                      const start = format(subDays(parseISO(end), 2), 'yyyy-MM-dd');
                      setEditingBooking(null);
                      setPrefillData({
                        start_date: start,
                        end_date: end,
                        start_availability: 'full',
                        end_availability: 'partial',
                      });
                      setIsModalOpen(true);
                    }}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      Nueva reserva hasta el {formatShortDate(selectedDayInfo.dateStr)} (Salida PARCIAL)
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Shared Visual Legend (without past-day grey since admin views all dates) */}
            <div className="mt-6">
              <CalendarLegend showPast={false} />
            </div>
          </div>

          {/* Bookings In Current Selected Month */}
          <div className="bg-white rounded-3xl border border-sand-200 shadow-sm p-6">
            <h3 className="text-base font-serif font-bold text-timber-950 mb-3 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <CalendarRange className="w-4 h-4 text-terracotta-600" />
                Reservas en este mes ({currentMonthBookings.length})
              </span>
              <span className="text-xs text-timber-500 font-sans font-normal">
                {format(currentMonth, 'MMMM yyyy', { locale: es })}
              </span>
            </h3>

            {currentMonthBookings.length === 0 ? (
              <p className="text-xs sm:text-sm text-timber-500 py-4 text-center">
                No hay reservas registradas en este mes. Haz clic en el calendario para añadir una.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {currentMonthBookings.map((b) => (
                  <div
                    key={b.id}
                    className="p-4 rounded-2xl border border-sand-200 bg-sand-50/50 hover:bg-sand-50 flex items-start justify-between gap-3 transition-colors"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        {renderBadge(b.status)}
                        <span className="text-xs text-timber-500 font-medium">
                          {getNightsCount(b.start_date, b.end_date)}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-timber-950">
                        {formatShortDate(b.start_date)} → {formatShortDate(b.end_date)}
                      </p>
                      {renderPartialIndicators(b)}
                      {b.notes && (
                        <p className="text-xs text-timber-600 mt-1.5 line-clamp-2 italic">
                          "{b.notes}"
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBooking(b);
                          setPrefillData(undefined);
                          setIsModalOpen(true);
                        }}
                        className="p-2 rounded-xl text-timber-600 hover:text-timber-900 hover:bg-white border border-transparent hover:border-sand-200 transition-colors"
                        title="Editar reserva"
                        aria-label="Editar reserva"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingBooking(b)}
                        className="p-2 rounded-xl text-rose-600 hover:text-rose-800 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors"
                        title="Eliminar reserva"
                        aria-label="Eliminar reserva"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. LIST VIEW */}
      {/* ========================================================================= */}
      {viewMode === 'list' && (
        <div className="bg-white rounded-3xl border border-sand-200 shadow-sm p-6 space-y-6">
          {/* Filter Bar & Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-sand-200">
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 lg:pb-0 scrollbar-none">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                  filter === 'all'
                    ? 'bg-timber-900 text-white'
                    : 'bg-sand-100 text-timber-700 hover:bg-sand-200'
                }`}
              >
                Todas ({bookings.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('upcoming')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                  filter === 'upcoming'
                    ? 'bg-timber-900 text-white'
                    : 'bg-sand-100 text-timber-700 hover:bg-sand-200'
                }`}
              >
                Próximas
              </button>
              <button
                type="button"
                onClick={() => setFilter('past')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                  filter === 'past'
                    ? 'bg-timber-900 text-white'
                    : 'bg-sand-100 text-timber-700 hover:bg-sand-200'
                }`}
              >
                Pasadas
              </button>
            </div>

            {/* Search Input */}
            <div className="relative min-w-[240px]">
              <Search className="w-4 h-4 text-timber-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por notas o fecha..."
                className="w-full pl-9 pr-4 py-2 rounded-xl text-xs bg-sand-50 border border-sand-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-terracotta-500"
              />
            </div>
          </div>

          {/* Bookings List Cards */}
          {loading ? (
            <div className="py-12 text-center text-timber-500 text-sm">
              Cargando reservas...
            </div>
          ) : filteredBookings.length === 0 ? (
            <div className="py-12 text-center">
              <CalendarIcon className="w-10 h-10 text-sand-300 mx-auto mb-3" />
              <p className="text-timber-700 font-medium text-sm">No se encontraron reservas con este filtro.</p>
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setSearchTerm('');
                }}
                className="mt-3 text-xs text-terracotta-600 font-bold hover:underline"
              >
                Limpiar filtros
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredBookings.map((booking) => {
                const isPast = booking.end_date < todayStr;
                const isCurrent = booking.start_date <= todayStr && todayStr <= booking.end_date;

                return (
                  <div
                    key={booking.id}
                    className={`p-5 rounded-2xl border transition-all flex flex-col justify-between ${
                      isCurrent
                        ? 'border-terracotta-300 bg-sand-50/80 ring-2 ring-terracotta-400/40'
                        : isPast
                        ? 'border-sand-200 bg-white/70 opacity-80'
                        : 'border-sand-200 bg-white hover:border-sand-300 shadow-sm'
                    }`}
                  >
                    <div>
                      {/* Card Header */}
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                          {renderBadge(booking.status)}
                          {isCurrent && (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                              En curso
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-semibold text-timber-500">
                          {getNightsCount(booking.start_date, booking.end_date)}
                        </span>
                      </div>

                      {/* Dates */}
                      <div className="mb-3">
                        <p className="text-sm font-bold text-timber-950">
                          {formatDisplayDate(booking.start_date)}
                        </p>
                        <p className="text-xs text-timber-500">
                          hasta el {formatDisplayDate(booking.end_date)}
                        </p>
                        {renderPartialIndicators(booking)}
                      </div>

                      {/* Notes Section */}
                      {booking.notes ? (
                        <div className="p-3 rounded-xl bg-sand-50 text-xs text-timber-700 border border-sand-200/80 mb-4 whitespace-pre-wrap">
                          {booking.notes}
                        </div>
                      ) : (
                        <p className="text-xs text-timber-400 italic mb-4">
                          Sin notas o datos de huésped
                        </p>
                      )}
                    </div>

                    {/* Card Actions */}
                    <div className="pt-3 border-t border-sand-100 flex items-center justify-between">
                      <span className="text-[10px] text-timber-400">
                        {booking.created_at ? `Creado: ${booking.created_at.split('T')[0]}` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBooking(booking);
                            setPrefillData(undefined);
                            setIsModalOpen(true);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-sand-200 text-timber-700 hover:text-timber-950 hover:bg-sand-50 text-xs font-medium inline-flex items-center gap-1 transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingBooking(booking)}
                          className="p-1.5 rounded-lg text-rose-600 hover:text-rose-800 hover:bg-rose-50 transition-colors"
                          title="Eliminar reserva"
                          aria-label="Eliminar reserva"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* BOOKING MODAL (CREATE / EDIT) */}
      {/* ========================================================================= */}
      <BookingModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingBooking(null);
          setPrefillData(undefined);
        }}
        initialBooking={editingBooking}
        existingBookings={bookings}
        initialStartDate={prefillData?.start_date}
        initialEndDate={prefillData?.end_date}
        initialStartAvailability={prefillData?.start_availability}
        initialEndAvailability={prefillData?.end_availability}
        onSave={async (bookingInput: BookingInput, id?: string) => {
          const res = await onSaveBooking(bookingInput, id);
          if (res.success) {
            setSelectedDayStr(null);
          }
          return res.success;
        }}
      />

      {/* ========================================================================= */}
      {/* CONFIRM DELETE MODAL */}
      {/* ========================================================================= */}
      <ConfirmModal
        isOpen={deletingBooking !== null}
        title="Eliminar Reserva"
        message={
          deletingBooking
            ? `¿Estás seguro de que deseas eliminar la reserva del ${formatShortDate(deletingBooking.start_date)} al ${formatShortDate(deletingBooking.end_date)}? Esta acción liberará sus franjas en el calendario inmediatamente.`
            : ''
        }
        confirmLabel="Sí, eliminar definitivamente"
        cancelLabel="Cancelar"
        isDestructive={true}
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingBooking(null)}
      />
    </div>
  );
};
