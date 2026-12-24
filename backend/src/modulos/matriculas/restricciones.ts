/**
 * La llave de `cobros` hacia `planes`, por su nombre en la base: choca si el plan se eliminó mientras se registraba una inscripción o una renovación
 * (037, criterio 7.4). El cobro se inserta antes que sus matrículas (039b) y ya bloquea el plan, así que solo esta puede chocar. Quien inserta la traduce a 409 `PLAN_NO_DISPONIBLE`
 * después del `ROLLBACK`.
 */
export const LLAVE_DEL_PLAN = 'cobros_academia_id_plan_id_fkey';
