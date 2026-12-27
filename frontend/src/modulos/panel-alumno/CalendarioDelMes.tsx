import type { RegistroDeAsistencia, RegistroDeFalta } from '@aquagestion/contratos';
import { Check, Clock, Icono, X, type ComponenteIcono } from '../../componentes/iconos';
import { INICIALES_DE_LA_SEMANA, semanasDelMes } from './calendario';

type Registro = RegistroDeAsistencia | RegistroDeFalta;

type Estado = 'PUNTUAL' | 'TARDE' | 'FALTA';

/** El estado de un registro del día: puntual, tarde o falta (DT-38). */
function estadoDe(registro: Registro): Estado {
  return registro.tipo === 'FALTA' ? 'FALTA' : registro.estadoLlegada === 'PUNTUAL' ? 'PUNTUAL' : 'TARDE';
}

/** Puntual con éxito y check, tarde con atención y reloj, falta con error y aspa (DT-38): el ícono lleva el significado además del color. */
const ASPECTO: Readonly<Record<Estado, { celda: string; icono: ComponenteIcono; palabra: string }>> = {
  PUNTUAL: { celda: 'bg-exito-fondo text-exito', icono: Check, palabra: 'Puntual' },
  TARDE: { celda: 'bg-atencion-fondo text-atencion', icono: Clock, palabra: 'Tarde' },
  FALTA: { celda: 'bg-error-fondo text-error', icono: X, palabra: 'Falta' },
};

const TEXTO_AUTORIZADA = 'Autorizada fuera de horario';

interface Propiedades {
  /** El mes `AAAA-MM` de los registros. */
  mes: string;
  /** Los registros de `GET /api/mi-panel/asistencias`, en el orden de la lista. */
  registros: readonly Registro[];
}

/**
 * El calendario del mes de «Mi asistencia» (spec 021c, criterio 90; DT-37, DT-38, DT-51). Es decorativo (`aria-hidden`): la lista del mes y los totales,
 * justo arriba y abajo, dicen lo mismo para los lectores de pantalla. Los días salen del texto `AAAA-MM`, no del reloj del navegador. Cada día con
 * registros lleva el fondo del primero y un ícono por registro; una asistencia autorizada en otro horario lleva además una marca ámbar en la esquina.
 */
export function CalendarioDelMes({ mes, registros }: Propiedades) {
  const semanas = semanasDelMes(mes);
  const porDia = new Map<number, Registro[]>();
  for (const registro of registros) {
    if (!registro.fecha.startsWith(`${mes}-`)) continue;
    const dia = Number(registro.fecha.slice(8, 10));
    porDia.set(dia, [...(porDia.get(dia) ?? []), registro]);
  }
  const hayAutorizada = registros.some((r) => r.tipo === 'ASISTENCIA' && r.fueraDeHorario === true);

  return (
    <div aria-hidden="true" data-testid="calendario-del-mes" className="space-y-3">
      <div className="grid grid-cols-7 gap-1.5 text-center sm:gap-2">
        {INICIALES_DE_LA_SEMANA.map((inicial, i) => (
          <span key={i} className="text-etiqueta font-semibold text-pizarra">
            {inicial}
          </span>
        ))}
        {semanas.flat().map((dia, i) => {
          if (dia === null) return <span key={`hueco-${i}`} />;
          const delDia = porDia.get(dia) ?? [];
          const primero = delDia[0];
          const autorizada = delDia.some((r) => r.tipo === 'ASISTENCIA' && r.fueraDeHorario === true);
          return (
            <span
              key={dia}
              data-dia={dia}
              data-estado={primero ? estadoDe(primero) : undefined}
              data-autorizada={autorizada ? 'true' : undefined}
              className={`relative flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-control text-etiqueta font-bold tabular-nums ${
                primero ? ASPECTO[estadoDe(primero)].celda : 'bg-suave text-pizarra'
              }`}
            >
              {dia}
              {delDia.length > 0 ? (
                <span className="flex flex-wrap items-center justify-center gap-0.5">
                  {delDia.map((registro, indice) => (
                    <Icono key={indice} icono={ASPECTO[estadoDe(registro)].icono} strokeWidth={3} className="size-3" />
                  ))}
                </span>
              ) : null}
              {autorizada ? <span className="absolute top-1 right-1 size-2 rounded-full bg-atencion" /> : null}
            </span>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-etiqueta text-noche">
        {(Object.keys(ASPECTO) as Estado[]).map((estado) => (
          <span key={estado} className="inline-flex items-center gap-1.5">
            <span className={`grid size-5 place-items-center rounded-full ${ASPECTO[estado].celda}`}>
              <Icono icono={ASPECTO[estado].icono} strokeWidth={3} className="size-3" />
            </span>
            {ASPECTO[estado].palabra}
          </span>
        ))}
        {hayAutorizada ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="grid size-5 place-items-center">
              <span className="size-2 rounded-full bg-atencion" />
            </span>
            {TEXTO_AUTORIZADA}
          </span>
        ) : null}
      </div>
    </div>
  );
}
