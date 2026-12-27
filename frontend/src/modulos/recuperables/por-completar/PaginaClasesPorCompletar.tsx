import {
  type AlumnoDelMesPasado,
  type AlumnoPorCompletar,
  type ClasesPorCompletar,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { esErrorDeApi } from '../../../api/cliente';
import {
  Alerta,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  ESTILO_SEGMENTADO,
  estiloSegmento,
  Insignia,
} from '../../../componentes/ui';
import { mensajeGeneral } from '../../../lib/errores';
import { mesAnterior, nombreDelMes, ultimoDiaDelMes } from '../../../lib/fechas';
import { useAlPerderSesion } from '../../sesion/hooks';
import { RequierePermiso } from '../../sesion/RequierePermiso';
import { clasesExtraEnTexto, leQuedanEnTexto } from '../extras/mensajes';
import { useClasesPorCompletar } from './hooks';

/**
 * `/panel/clases-por-completar` (045b, criterios 31 y 33; P-4, D-08, D-37): a quién le faltan clases por programar este mes y quién tiene clases del mes
 * pasado sin usar y sin pasar. Cada fila lleva a la ficha, donde se asignan o se pasan. El sistema no envía ningún mensaje. Solo con
 * `AGENDAR_RECUPERACION`; qué alumnos salen y cuántas clases son lo decide la API.
 */
export function PaginaClasesPorCompletar() {
  return (
    <RequierePermiso permiso="AGENDAR_RECUPERACION">
      <Contenido />
    </RequierePermiso>
  );
}

type Lista = 'este-mes' | 'mes-pasado';

/** «3», o «200+» si la lista viene recortada. */
function contador({ alumnos, hayMas }: { alumnos: readonly unknown[]; hayMas: boolean }): string {
  return `${alumnos.length}${hayMas ? '+' : ''}`;
}

function Contenido() {
  const consulta = useClasesPorCompletar();
  useAlPerderSesion(consulta.error);
  // La pestaña va en la dirección: al volver de una ficha se sigue en la misma lista.
  const [parametros, setParametros] = useSearchParams();
  const lista: Lista = parametros.get('lista') === 'mes-pasado' ? 'mes-pasado' : 'este-mes';
  const datos = consulta.data;

  const elegir = (elegida: Lista) => setParametros(elegida === 'este-mes' ? {} : { lista: elegida }, { replace: true });

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Clases por completar</h1>
      <p className="text-pizarra">
        Abre la ficha de cada alumno para programarle o pasarle sus clases. El sistema no envía mensajes: avisa tú a la
        familia.
      </p>

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar las listas. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <div role="group" aria-label="Lista que se muestra" className={ESTILO_SEGMENTADO}>
            <button
              type="button"
              aria-pressed={lista === 'este-mes'}
              onClick={() => elegir('este-mes')}
              className={estiloSegmento(lista === 'este-mes')}
            >
              Este mes ({contador(datos.esteMes)})
            </button>
            <button
              type="button"
              aria-pressed={lista === 'mes-pasado'}
              onClick={() => elegir('mes-pasado')}
              className={estiloSegmento(lista === 'mes-pasado')}
            >
              Del mes pasado ({contador(datos.mesPasado)})
            </button>
          </div>
          {lista === 'este-mes' ? <EsteMes datos={datos} /> : <DelMesPasado datos={datos} />}
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>
              {esErrorDeApi(consulta.error, 403)
                ? 'No tienes permiso para ver estas listas.'
                : mensajeGeneral(consulta.error)}
            </Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando las listas…" />
      )}
    </div>
  );
}

function EsteMes({ datos }: { datos: ClasesPorCompletar }) {
  const mes = nombreDelMes(datos.mes);
  const { alumnos, hayMas } = datos.esteMes;
  const ultimoDia = Number(ultimoDiaDelMes(datos.mes).slice(8));
  return (
    <ListaDeAlumnos
      titulo="Alumnos con clases por programar"
      explicacion={`Les faltan programar clases de ${mes}. Las pueden usar hasta el ${ultimoDia} de ${mes}.`}
      vacio="Nadie tiene clases por programar este mes."
      alCompletar="Al completar sus clases"
      cantidad={alumnos.length}
      hayMas={hayMas}
    >
      {alumnos.map((alumno) => (
        <FilaDeEsteMes key={alumno.alumnoId} alumno={alumno} />
      ))}
    </ListaDeAlumnos>
  );
}

function DelMesPasado({ datos }: { datos: ClasesPorCompletar }) {
  const mes = nombreDelMes(datos.mes);
  const anterior = nombreDelMes(mesAnterior(datos.mes));
  const { alumnos, hayMas } = datos.mesPasado;
  return (
    <ListaDeAlumnos
      titulo="Alumnos con clases del mes pasado"
      explicacion={`No usaron todas sus clases de ${anterior} y todavía no se las pasaron a ${mes}.`}
      vacio={`No hay clases de ${anterior} por pasar.`}
      alCompletar="Al pasarlas"
      cantidad={alumnos.length}
      hayMas={hayMas}
    >
      {alumnos.map((alumno) => (
        <FilaDelMesPasado key={alumno.alumnoId} alumno={alumno} />
      ))}
    </ListaDeAlumnos>
  );
}

function ListaDeAlumnos({
  titulo,
  explicacion,
  vacio,
  alCompletar,
  cantidad,
  hayMas,
  children,
}: {
  titulo: string;
  explicacion: string;
  vacio: string;
  /** Cómo empieza la frase que dice cuándo aparecen los siguientes. */
  alCompletar: string;
  cantidad: number;
  hayMas: boolean;
  children: ReactNode;
}) {
  if (cantidad === 0) return <p className="tarjeta p-4 text-pizarra sm:p-6">{vacio}</p>;
  return (
    <>
      <p className="text-noche">{explicacion}</p>
      <ul aria-label={titulo} className="grid gap-3 lg:grid-cols-2">
        {children}
      </ul>
      {hayMas ? (
        <p className="text-sm text-pizarra">
          Se muestran los primeros {cantidad}. {alCompletar}, aparecen los siguientes.
        </p>
      ) : null}
    </>
  );
}

/** La fila entera es el enlace a la sección de la ficha donde se resuelve. */
function Fila({
  alumno,
  seccion,
  insignia,
  detalle,
}: {
  alumno: AlumnoPorCompletar | AlumnoDelMesPasado;
  seccion: 'clases-del-mes' | 'clases-recuperables';
  insignia: string;
  detalle?: string;
}) {
  return (
    <li className="min-w-0">
      <Link
        to={`/panel/alumnos/${encodeURIComponent(alumno.alumnoId)}#${seccion}`}
        className="tarjeta elevar flex h-full min-h-11 flex-col gap-2 p-4"
      >
        <span className="flex flex-wrap items-start justify-between gap-2">
          <span className="min-w-0 titulo-tarjeta break-words">
            {alumno.apellidos}, {alumno.nombres}
          </span>
          <Insignia color="ambar">{insignia}</Insignia>
        </span>
        <span className="text-sm text-pizarra tabular-nums">
          Nivel {NOMBRE_NIVEL[alumno.nivel]}
          {detalle ? ` · ${detalle}` : null}
        </span>
      </Link>
    </li>
  );
}

function FilaDeEsteMes({ alumno }: { alumno: AlumnoPorCompletar }) {
  // Como en la ficha: sin clases extra no se nombran.
  const detalle = [
    leQuedanEnTexto(alumno.restantes),
    `${alumno.enSuHorario} en su horario`,
    ...(alumno.extras > 0 ? [clasesExtraEnTexto(alumno.extras)] : []),
  ].join(' · ');
  return (
    <Fila
      alumno={alumno}
      seccion="clases-del-mes"
      insignia={alumno.porAsignar === 1 ? 'Falta programar 1' : `Faltan programar ${alumno.porAsignar}`}
      detalle={detalle}
    />
  );
}

function FilaDelMesPasado({ alumno }: { alumno: AlumnoDelMesPasado }) {
  return (
    <Fila
      alumno={alumno}
      seccion="clases-recuperables"
      insignia={alumno.noUsadas === 1 ? '1 clase sin usar' : `${alumno.noUsadas} clases sin usar`}
    />
  );
}
