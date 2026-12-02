-- ==============================================================================
-- CASA VACACIONAL IMASARU: DISPONIBILIDAD POR DÍAS COMPLETOS Y PARCIALES
-- ==============================================================================
-- Migración incremental, idempotente y 100% compatible con reservas existentes.
--
-- QUÉ HACE ESTE SCRIPT:
-- 1. Añade las columnas start_availability y end_availability a public.bookings
--    con valor por defecto 'full' (preservando intacto el comportamiento de
--    todas las reservas y bloqueos anteriores sin liberar ninguna fecha).
-- 2. Añade restricciones CHECK para garantizar valores válidos ('full'/'partial')
--    y evitar rangos imposibles en un mismo día (entrada parcial + salida parcial).
-- 3. Crea funciones auxiliares de cálculo de franjas (mañana/tarde) y un trigger
--    atómico BEFORE INSERT OR UPDATE con bloqueo transaccional
--    (pg_advisory_xact_lock) para impedir condiciones de carrera y solapamientos
--    en la misma mitad del día, permitiendo reservas consecutivas compatibles.
--
-- NO ELIMINA TABLAS NI DATOS. NO MODIFICA POLÍTICAS RLS EXISTENTES.
-- ==============================================================================

-- 1. Añadir columnas con valor predeterminado 'full' (idempotente)
ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS start_availability TEXT NOT NULL DEFAULT 'full';

ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS end_availability TEXT NOT NULL DEFAULT 'full';

-- Asegurar que no queden valores nulos en registros existentes
UPDATE public.bookings
SET start_availability = 'full'
WHERE start_availability IS NULL;

UPDATE public.bookings
SET end_availability = 'full'
WHERE end_availability IS NULL;

-- 2. Añadir restricciones CHECK de forma idempotente
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'bookings_start_availability_check'
          AND conrelid = 'public.bookings'::regclass
    ) THEN
        ALTER TABLE public.bookings
            ADD CONSTRAINT bookings_start_availability_check
            CHECK (start_availability IN ('full', 'partial'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'bookings_end_availability_check'
          AND conrelid = 'public.bookings'::regclass
    ) THEN
        ALTER TABLE public.bookings
            ADD CONSTRAINT bookings_end_availability_check
            CHECK (end_availability IN ('full', 'partial'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'bookings_valid_half_day_range'
          AND conrelid = 'public.bookings'::regclass
    ) THEN
        ALTER TABLE public.bookings
            ADD CONSTRAINT bookings_valid_half_day_range
            CHECK (
                end_date > start_date
                OR (
                    end_date = start_date
                    AND NOT (start_availability = 'partial' AND end_availability = 'partial')
                )
            );
    END IF;
END $$;

-- 3. Funciones puras de conversión a franjas de medio día (slots enteros)
-- Cada fecha d tiene dos franjas:
--   2 * d     = MAÑANA (mitad izquierda)
--   2 * d + 1 = TARDE  (mitad derecha)
--
-- Entrada COMPLETA: empieza en 2 * start_date     (mañana ocupada, tarde ocupada)
-- Entrada PARCIAL:  empieza en 2 * start_date + 1 (mañana libre, tarde ocupada)
-- Salida COMPLETA:  termina en 2 * end_date + 1   (mañana ocupada, tarde ocupada)
-- Salida PARCIAL:   termina en 2 * end_date       (mañana ocupada, tarde libre)
CREATE OR REPLACE FUNCTION public.booking_slot_start(
    p_start_date DATE,
    p_start_availability TEXT
)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT ((p_start_date - DATE '1970-01-01') * 2)
        + CASE WHEN COALESCE(p_start_availability, 'full') = 'partial' THEN 1 ELSE 0 END;
$$;

CREATE OR REPLACE FUNCTION public.booking_slot_end(
    p_end_date DATE,
    p_end_availability TEXT
)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT ((p_end_date - DATE '1970-01-01') * 2)
        + CASE WHEN COALESCE(p_end_availability, 'full') = 'partial' THEN 0 ELSE 1 END;
$$;

-- 4. Trigger atómico para evitar solapamientos de mitades y condiciones de carrera
CREATE OR REPLACE FUNCTION public.prevent_booking_half_day_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_new_start_slot INTEGER;
    v_new_end_slot INTEGER;
    v_conflict RECORD;
BEGIN
    -- Normalizar valores por defecto
    NEW.start_availability := COALESCE(NEW.start_availability, 'full');
    NEW.end_availability := COALESCE(NEW.end_availability, 'full');

    -- Salida anticipada en UPDATE si no cambian fechas, disponibilidad ni estado
    -- (permite editar únicamente notas en reservas históricas sin generar falsos conflictos)
    IF TG_OP = 'UPDATE'
       AND NEW.start_date IS NOT DISTINCT FROM OLD.start_date
       AND NEW.end_date IS NOT DISTINCT FROM OLD.end_date
       AND NEW.start_availability IS NOT DISTINCT FROM COALESCE(OLD.start_availability, 'full')
       AND NEW.end_availability IS NOT DISTINCT FROM COALESCE(OLD.end_availability, 'full')
       AND NEW.status IS NOT DISTINCT FROM OLD.status
    THEN
        RETURN NEW;
    END IF;

    -- Solo validar estados que bloquean disponibilidad
    IF NEW.status NOT IN ('booked', 'blocked', 'maintenance') THEN
        RETURN NEW;
    END IF;

    -- Validar coherencia de fechas y franjas
    IF NEW.end_date < NEW.start_date THEN
        RAISE EXCEPTION 'La fecha de salida no puede ser anterior a la fecha de entrada.'
            USING ERRCODE = '22007';
    END IF;

    v_new_start_slot := public.booking_slot_start(NEW.start_date, NEW.start_availability);
    v_new_end_slot := public.booking_slot_end(NEW.end_date, NEW.end_availability);

    IF v_new_start_slot > v_new_end_slot THEN
        RAISE EXCEPTION 'Para una reserva en el mismo día, al menos la entrada o la salida debe ser completa.'
            USING ERRCODE = '22007';
    END IF;

    -- Bloqueo transaccional para evitar condiciones de carrera entre peticiones concurrentes
    PERFORM pg_advisory_xact_lock(hashtext('public.bookings_half_day_overlap'));

    -- Comprobar si alguna otra reserva/bloqueo activo ocupa alguna franja en común
    SELECT b.id, b.start_date, b.end_date
    INTO v_conflict
    FROM public.bookings b
    WHERE b.id IS DISTINCT FROM NEW.id
      AND b.status IN ('booked', 'blocked', 'maintenance')
      AND public.booking_slot_start(b.start_date, b.start_availability) <= v_new_end_slot
      AND public.booking_slot_end(b.end_date, b.end_availability) >= v_new_start_slot
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Solapamiento detectado: las franjas seleccionadas coinciden con una reserva existente (% a %).',
            v_conflict.start_date, v_conflict.end_date
            USING ERRCODE = '23P01';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_booking_half_day_overlap ON public.bookings;

CREATE TRIGGER trg_prevent_booking_half_day_overlap
    BEFORE INSERT OR UPDATE ON public.bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_booking_half_day_overlap();
