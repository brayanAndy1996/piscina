-- Historia 043b · Asistencia sin pago (D-43 punto 19; criterio 22): el quinto tipo de asistencia. Va solo en su migración porque PostgreSQL no deja usar el valor en la misma transacción que lo crea.
-- No convierte datos ni exige recrear la base.
ALTER TYPE "tipo_asistencia" ADD VALUE 'SIN_PAGO';
