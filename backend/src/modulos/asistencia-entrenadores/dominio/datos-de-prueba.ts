import type { MarcaDeSesion, ParticularDelDia, SesionDeEntrenador } from './tipos';

/** Datos de las unitarias del dominio: el lunes 08/03/2027 (fecha fija: nada depende del día en que corren). */
export const LUNES = '2027-03-08';
/** El instante de esa fecha y hora (`HH:MM`, `HH:MM:SS` o `HH:MM:SS.mmm`) en Lima (UTC-5, sin horario de verano). */
export const a = (hora: string, fecha = LUNES): Date =>
  new Date(`${fecha}T${hora.length === 5 ? `${hora}:00` : hora}-05:00`);

export function marca(entrenadorId = 'e1', datos: Partial<MarcaDeSesion> = {}): MarcaDeSesion {
  return {
    id: `marca-${entrenadorId}-${datos.tipo ?? 'TITULAR'}`,
    entrenadorId,
    tipo: 'TITULAR',
    llegadaEn: a('16:55'),
    estadoLlegada: 'PUNTUAL',
    metodo: 'QR',
    motivo: null,
    registradoPor: 'secretaria',
    continuaDe: null,
    ...datos,
  };
}

export function sesion(hora: string, datos: Partial<SesionDeEntrenador> = {}): SesionDeEntrenador {
  const fin = `${String(Number(hora.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return {
    claseId: `c${hora}`,
    fecha: LUNES,
    nivel: 'BASICO',
    horaInicio: hora,
    horaFin: fin,
    titularId: 'e1',
    cerrada: false,
    conFalta: false,
    marca: null,
    anuladaPara: [],
    cambiadaYaEmpezada: false,
    titularAusente: false,
    ...datos,
  };
}

export const particular = (horaInicio: string, duracionMinutos = 60, entrenadorId = 'e1'): ParticularDelDia => ({
  entrenadorId,
  fecha: LUNES,
  horaInicio,
  duracionMinutos,
});
