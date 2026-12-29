import { type AlumnoPorEmpezar, type AlumnoPorReactivar, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { type ReactNode, useId, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Icono, ChevronDown } from '../../componentes/iconos';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMensualidadesAparte } from './hooks';

/**
 * «Por reactivar» y «Por empezar» (043a, criterios 19 y 20 b): dos listas aparte de los cuatro estados, con su cantidad. Van plegadas para no
 * empujar el listado del mes; las dos las calcula la API y no dependen de los filtros. Se muestran solo en el mes en curso.
 */
export function ListasAparte() {
  const consulta = useMensualidadesAparte(true);
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  if (!datos) {
    return consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
      <p className="text-pizarra">No pudimos consultar quién está por empezar o por reactivar.</p>
    ) : null;
  }

  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <Lista
        titulo="Por reactivar"
        cantidad={datos.porReactivar.alumnos.length}
        hayMas={datos.porReactivar.hayMas}
        ayuda="Ya pagaron y siguen bloqueados. Entra a su ficha para pulsar «Reactivar cuenta»."
        vacia="Nadie está esperando que se reactive su cuenta."
      >
        {datos.porReactivar.alumnos.map((alumno) => (
          <Fila key={alumno.alumnoId} alumno={alumno}>
            Bloqueada desde el {formatearFechaCalendario(alumno.bloqueadaDesde)}
            {alumno.pagadoHasta ? ` · Pagado hasta el ${formatearFechaCalendario(alumno.pagadoHasta)}` : ''}
          </Fila>
        ))}
      </Lista>
      <Lista
        titulo="Por empezar"
        cantidad={datos.porEmpezar.alumnos.length}
        hayMas={datos.porEmpezar.hayMas}
        ayuda="Tienen pagado un mes que todavía no empieza y ninguno de los estados de este mes."
        vacia="Nadie tiene solo meses por empezar."
      >
        {datos.porEmpezar.alumnos.map((alumno) => (
          <Fila key={alumno.alumnoId} alumno={alumno}>
            {alumno.plan.nombre} · Empieza el {formatearFechaCalendario(alumno.fechaInicio)}
          </Fila>
        ))}
      </Lista>
    </div>
  );
}

function Lista({
  titulo,
  cantidad,
  hayMas,
  ayuda,
  vacia,
  children,
}: {
  titulo: string;
  cantidad: number;
  hayMas: boolean;
  ayuda: string;
  vacia: string;
  children: ReactNode;
}) {
  const [abierta, setAbierta] = useState(false);
  const id = useId();
  const idContenido = `${id}-contenido`;
  return (
    <section aria-labelledby={id} className="tarjeta">
      <h2>
        <button
          id={id}
          type="button"
          aria-expanded={abierta}
          aria-controls={idContenido}
          onClick={() => setAbierta((antes) => !antes)}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-tarjeta p-4 text-left focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
        >
          <span className="titulo-tarjeta tabular-nums">
            {titulo} ({hayMas ? `más de ${cantidad}` : cantidad})
          </span>
          <Icono icono={ChevronDown} className={`size-5 shrink-0 text-aqua-profundo ${abierta ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      {abierta ? (
        <div id={idContenido} className="space-y-3 px-4 pb-4">
          <p className="text-sm text-pizarra">{ayuda}</p>
          {cantidad === 0 ? (
            <p className="text-pizarra">{vacia}</p>
          ) : (
            <ul aria-label={titulo} className="max-h-96 space-y-2 overflow-y-auto">
              {children}
            </ul>
          )}
          {hayMas ? <p className="text-sm text-pizarra">Se muestran los primeros {cantidad}.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function Fila({ alumno, children }: { alumno: AlumnoPorEmpezar | AlumnoPorReactivar; children: ReactNode }) {
  return (
    <li>
      <Link
        to={`/panel/alumnos/${encodeURIComponent(alumno.alumnoId)}`}
        className="hundido flex min-h-11 flex-col p-3 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
      >
        <span className="font-semibold break-words text-noche">
          {alumno.apellidos}, {alumno.nombres}
        </span>
        <span className="text-sm tabular-nums text-pizarra">
          Nivel {NOMBRE_NIVEL[alumno.nivel]} · {children}
        </span>
      </Link>
    </li>
  );
}
