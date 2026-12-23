/**
 * La llave de `matriculas` hacia `planes`, por su nombre en la base: choca si el plan se eliminó mientras se registraba una inscripción o una renovación
 * (037, criterio 7.4). Quien inserta la matrícula la traduce a 409 `PLAN_NO_DISPONIBLE` después del `ROLLBACK`.
 */
export const LLAVE_DEL_PLAN = 'matriculas_academia_id_plan_id_fkey';
