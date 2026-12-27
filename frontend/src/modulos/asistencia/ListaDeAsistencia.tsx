import { type AsistenciaDelMes, NOMBRE_DIA, type RegistroDeAsistencia } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { Insignia } from '../../componentes/ui';
import { diaDeLaSemanaDeFecha, formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { diaYMesCorto } from '../cierres/etiquetas';
import { ETIQUETA_REGISTRO } from './mensajes';

interface Propiedades {
  datos: AsistenciaDelMes;
  /** El mes de `datos` (`AAAA-MM`): solo para los textos. */
  mes: string;
  /** «Manual» o «Posterior» junto a la hora de llegada: lo ve el personal, no la familia (spec 011, criterio 18). */
  mostrarOrigen?: boolean;
  /** El texto cuando no hubo mensualidad ese mes, según quién lee («No tuvo…» o «No tuviste…»). */
  sinMensualidad?: string;
  /** Solo en «Mi asistencia» (spec 021c, criterio 90): el calendario del mes, entre los totales y la lista. Sin esta propiedad no se dibuja. */
  calendario?: ReactNode;
}

function textoDeLlegada(registro: RegistroDeAsistencia, mostrarOrigen: boolean): string {
  const origen = !mostrarOrigen
    ? null
    : registro.registroPosterior
      ? 'Posterior'
      : registro.metodo === 'MANUAL'
        ? 'Manual'
        : null;
  return `Llegó a las ${registro.horaLlegada}${origen ? ` · ${origen}` : ''}`;
}

function Total({ etiqueta, valor }: { etiqueta: string; valor: string | number }) {
  return (
    <div className="hundido p-3">
      <dt className="text-sm text-pizarra">{etiqueta}</dt>
      <dd className="text-2xl font-extrabold tabular-nums text-noche">{valor}</dd>
    </div>
  );
}

/**
 * Los totales del mes y la lista de cada día con «Puntual», «Tarde» o «Falta» y la hora de llegada. La comparten la ficha de recepción
 * (`AsistenciaDelMes`, 009b) y el panel del alumno (011, DT-10). Los totales se cuentan de los registros que responde la API; las clases
 * restantes son las de la matrícula de ese mes.
 */
export function ListaDeAsistencia({
  datos,
  mes,
  mostrarOrigen = true,
  sinMensualidad = `No tuvo una mensualidad en ${formatearMes(mes)}.`,
  calendario,
}: Propiedades) {
  const puntuales = datos.registros.filter((r) => r.tipo === 'ASISTENCIA' && r.estadoLlegada === 'PUNTUAL').length;
  const tardes = datos.registros.filter((r) => r.tipo === 'ASISTENCIA' && r.estadoLlegada === 'TARDE').length;
  const faltas = datos.registros.filter((r) => r.tipo === 'FALTA').length;

  return (
    <>
      <dl aria-label={`Totales de ${formatearMes(mes)}`} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Total etiqueta="Puntual" valor={puntuales} />
        <Total etiqueta="Tarde" valor={tardes} />
        <Total etiqueta="Faltas" valor={faltas} />
        <Total etiqueta="Clases restantes" valor={datos.matricula ? datos.matricula.clasesRestantes : '—'} />
      </dl>
      {datos.matricula === null ? <p className="text-sm text-pizarra">{sinMensualidad}</p> : null}
      {calendario}
      {datos.registros.length === 0 ? (
        <p className="text-pizarra">No hay asistencias ni faltas en {formatearMes(mes)}.</p>
      ) : (
        <ul aria-label={`Asistencia de ${formatearMes(mes)}`} className="divide-y divide-separador">
          {datos.registros.map((registro) => {
            const etiqueta =
              registro.tipo === 'FALTA' ? ETIQUETA_REGISTRO.FALTA : ETIQUETA_REGISTRO[registro.estadoLlegada];
            const color = registro.tipo === 'FALTA' ? 'rojo' : registro.estadoLlegada === 'PUNTUAL' ? 'verde' : 'ambar';
            return (
              <li
                key={`${registro.fecha}-${registro.clase.horaInicio}-${registro.tipo}-${registro.recuperacion ? 'R' : registro.recuperacionAgendada ? 'A' : registro.claseExtra ? 'E' : 'N'}`}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium text-noche">
                    {NOMBRE_DIA[diaDeLaSemanaDeFecha(registro.fecha)]} {formatearFechaCalendario(registro.fecha)}
                  </p>
                  <p className="text-sm text-pizarra">
                    Clase de {registro.clase.horaInicio} a {registro.clase.horaFin}
                    {registro.recuperacion
                      ? ` · Recupera la clase cerrada del ${diaYMesCorto(registro.recuperacion.fechaCerrada)}`
                      : ''}
                    {registro.recuperacionAgendada
                      ? ` · Recupera una clase no usada de ${formatearMes(registro.recuperacionAgendada.mesOrigen)}`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  {registro.recuperacion || registro.recuperacionAgendada ? (
                    <Insignia color="azul">Recuperación</Insignia>
                  ) : null}
                  {registro.claseExtra ? <Insignia color="azul">Clase extra</Insignia> : null}
                  {registro.tipo === 'ASISTENCIA' && registro.fueraDeHorario ? (
                    <Insignia color="ambar">Autorizada fuera de horario</Insignia>
                  ) : null}
                  {registro.tipo === 'ASISTENCIA' && registro.sinPago ? (
                    <Insignia color="ambar">Sin pago</Insignia>
                  ) : null}
                  <Insignia color={color}>{etiqueta}</Insignia>
                  {registro.tipo === 'ASISTENCIA' ? (
                    <span className="text-sm text-pizarra">{textoDeLlegada(registro, mostrarOrigen)}</span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
