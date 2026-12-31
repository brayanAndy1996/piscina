/** El rol y el estado de un «entrenador con carnet» (spec 047, «Definiciones»; DT-6): un usuario `ENTRENADOR` y `ACTIVO`. La condición se define solo aquí. */
export const ROL_CON_CARNET = 'ENTRENADOR';
export const ESTADO_CON_CARNET = 'ACTIVO';

export function esEntrenadorConCarnet(usuario: { rol: string; estado: string } | null | undefined): boolean {
  return usuario?.rol === ROL_CON_CARNET && usuario.estado === ESTADO_CON_CARNET;
}
