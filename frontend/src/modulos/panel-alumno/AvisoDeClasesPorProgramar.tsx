import { Aviso } from '../../componentes/ui';
import { nombreDelMes } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMisClasesPorProgramar } from './hooks';

/** «Te faltan programar 3 clases de marzo. Pídelas en recepción antes del 31 de marzo.» (045b, criterios 32 y 33); con una, en singular. */
export function textoDeClasesPorProgramar(porProgramar: number, hasta: string): string {
  const mes = nombreDelMes(hasta.slice(0, 7));
  const limite = `antes del ${Number(hasta.slice(8))} de ${mes}`;
  return porProgramar === 1
    ? `Te falta programar 1 clase de ${mes}. Pídela en recepción ${limite}.`
    : `Te faltan programar ${porProgramar} clases de ${mes}. Pídelas en recepción ${limite}.`;
}

/**
 * El aviso del alumno y del apoderado (045b, criterio 32; P-4, D-08, D-14). La cuenta y la fecha las da la API; sin clases por programar, mientras carga o si
 * la lectura falla no se muestra nada: el resto del panel sigue igual.
 */
export function AvisoDeClasesPorProgramar() {
  const consulta = useMisClasesPorProgramar();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;
  if (!datos || datos.porProgramar === 0) return null;
  return (
    <Aviso>
      <span className="text-base font-semibold">{textoDeClasesPorProgramar(datos.porProgramar, datos.hasta)}</span>
    </Aviso>
  );
}
