import {
  type ConsultaListadoMensualidades,
  ESTADOS_MENSUALIDAD,
  type EstadoMensualidad,
  estadoMensualidadSchema,
  type FilaDelListadoMensualidades,
  NIVELES,
  type NivelNatacion,
  NOMBRE_NIVEL,
  nivelNatacionSchema,
} from '@aquagestion/contratos';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Aviso,
  CampoSelect,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  Insignia,
  retrasoEscalonado,
} from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearMes, mesActualEnLima, mesAnterior } from '../../lib/fechas';
import { useAnchoDePagina } from '../panel/ancho';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { textoDeClase, textoDeHorario } from './campos';
import { COLOR_ESTADO_MENSUALIDAD, ETIQUETA_ESTADO_MENSUALIDAD, textoDeClasesUsadas } from './etiquetas';
import { useListadoMensualidades } from './hooks';
import { ListasAparte } from './ListasAparte';

/** Cuántos meses hacia atrás ofrece el filtro «Mes»: el mes en curso y los 11 anteriores. */
const MESES_OFRECIDOS = 12;

/** Los filtros tal como están en pantalla; el texto vacío es «Todos». */
interface Filtros {
  mes: string;
  estado: string;
  planId: string;
  nivel: string;
  claseId: string;
}

const SIN_FILTROS = { estado: '', planId: '', nivel: '', claseId: '' } as const;

/** Lo que viaja a la API: solo lo elegido. `mes` siempre va, así el listado y las opciones hablan del mismo mes. */
function consultaDe(filtros: Filtros): ConsultaListadoMensualidades {
  const estado = estadoMensualidadSchema.safeParse(filtros.estado);
  const nivel = nivelNatacionSchema.safeParse(filtros.nivel);
  return {
    mes: filtros.mes,
    ...(estado.success ? { estado: estado.data } : {}),
    ...(filtros.planId ? { planId: filtros.planId } : {}),
    ...(nivel.success ? { nivel: nivel.data } : {}),
    ...(filtros.claseId ? { claseId: filtros.claseId } : {}),
  };
}

/** El estado de `?estado=` si es uno de los cuatro; si no, «Todos» (texto vacío). */
function estadoInicial(valor: string | null): string {
  const estado = estadoMensualidadSchema.safeParse(valor);
  return estado.success ? estado.data : '';
}

function mesesParaElegir(mesEnCurso: string): string[] {
  const meses = [mesEnCurso];
  while (meses.length < MESES_OFRECIDOS) meses.push(mesAnterior(meses[meses.length - 1] ?? mesEnCurso));
  return meses;
}

interface OpcionDeHorario {
  id: string;
  etiqueta: string;
}

/**
 * Las opciones de «Plan» y «Horario»: los de las mensualidades del listado del mes sin otros filtros (la API de planes y clases es del
 * administrador y la secretaria también usa esta página). Un horario es una clase concreta: si dos clases comparten día y hora, se distinguen
 * por el nivel de los alumnos que las tienen.
 */
function opcionesDelCatalogo(filas: readonly FilaDelListadoMensualidades[]) {
  const planes = new Map<string, string>();
  const clases = new Map<string, { texto: string; dia: number; hora: string; niveles: Set<NivelNatacion> }>();
  for (const fila of filas) {
    planes.set(fila.mensualidad.plan.id, fila.mensualidad.plan.nombre);
    // Una fila sin clase (038a) no es una clase por la que filtrar.
    for (const clase of fila.mensualidad.clases) {
      if (clase.id === null) continue;
      const actual = clases.get(clase.id) ?? {
        texto: textoDeHorario(clase),
        dia: clase.diaSemana,
        hora: clase.horaInicio,
        niveles: new Set<NivelNatacion>(),
      };
      actual.niveles.add(fila.nivel);
      clases.set(clase.id, actual);
    }
  }
  const ordenadas = [...clases.entries()].sort(([, a], [, b]) => a.dia - b.dia || a.hora.localeCompare(b.hora));
  const repetidas = new Set<string>();
  const vistas = new Set<string>();
  for (const [, clase] of ordenadas) (vistas.has(clase.texto) ? repetidas : vistas).add(clase.texto);
  const horarios: OpcionDeHorario[] = ordenadas.map(([id, clase]) => {
    const niveles = [...clase.niveles].map((nivel) => NOMBRE_NIVEL[nivel]).join(' y ');
    return { id, etiqueta: repetidas.has(clase.texto) ? `${clase.texto} · ${niveles}` : clase.texto };
  });
  const listaDePlanes = [...planes.entries()]
    .map(([id, nombre]) => ({ id, nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { planes: listaDePlanes, horarios };
}

/**
 * `/panel/mensualidades`: quién está al día, por vencer, vencido o con un pago por verificar (HU-11, criterio 32 de 010). Los estados y los
 * totales los calcula la API; la web los muestra. Solo con `REGISTRAR_INSCRIPCION_Y_COBRO` (`ADMIN` y `SECRETARIA`).
 */
export function PaginaMensualidades() {
  return (
    <RequierePermiso permiso="REGISTRAR_INSCRIPCION_Y_COBRO">
      <ContenidoMensualidades />
    </RequierePermiso>
  );
}

function ContenidoMensualidades() {
  useAnchoDePagina('amplio');
  const mesEnCurso = mesActualEnLima();
  // `?estado=` (032, criterio 18) solo elige el filtro inicial: un valor que no es un estado se ignora y los cambios posteriores no se escriben en la dirección.
  const [parametros] = useSearchParams();
  const [filtros, setFiltros] = useState<Filtros>(() => ({
    mes: mesEnCurso,
    ...SIN_FILTROS,
    estado: estadoInicial(parametros.get('estado')),
  }));
  const consulta = useListadoMensualidades(consultaDe(filtros));
  // Las opciones salen del listado del mes sin otros filtros: con uno elegido seguirían apareciendo todas las demás.
  const catalogo = useListadoMensualidades({ mes: filtros.mes });
  useAlPerderSesion(consulta.error);
  useAlPerderSesion(catalogo.error);
  const opciones = useMemo(() => opcionesDelCatalogo(catalogo.data?.alumnos ?? []), [catalogo.data]);
  const meses = useMemo(() => mesesParaElegir(mesEnCurso), [mesEnCurso]);

  const listado = consulta.data;
  const actualizando = consulta.isPlaceholderData || (consulta.isFetching && listado !== undefined);
  const hayFiltros =
    filtros.estado !== '' ||
    filtros.planId !== '' ||
    filtros.nivel !== '' ||
    filtros.claseId !== '' ||
    filtros.mes !== mesEnCurso;
  // Un plan o un horario de otro mes no existe en este: al cambiar de mes se limpian.
  const cambiar = (campo: keyof Filtros, valor: string) =>
    setFiltros((previos) =>
      campo === 'mes' ? { ...previos, mes: valor, planId: '', claseId: '' } : { ...previos, [campo]: valor },
    );

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Mensualidades</h1>
      <p className="max-w-4xl text-pizarra">
        Mira quién está al día, por vencer, vencido o con un pago por verificar. Entra a un alumno para renovar su
        mensualidad.
      </p>

      <form
        aria-label="Filtros"
        onSubmit={(evento) => evento.preventDefault()}
        className="seccion space-y-3 p-4 sm:p-5"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1.3fr]">
          <CampoSelect etiqueta="Mes" value={filtros.mes} onChange={(e) => cambiar('mes', e.target.value)}>
            {meses.map((mes) => (
              <option key={mes} value={mes}>
                {formatearMes(mes)}
              </option>
            ))}
          </CampoSelect>
          <CampoSelect etiqueta="Estado" value={filtros.estado} onChange={(e) => cambiar('estado', e.target.value)}>
            <option value="">Todos</option>
            {ESTADOS_MENSUALIDAD.map((estado) => (
              <option key={estado} value={estado}>
                {ETIQUETA_ESTADO_MENSUALIDAD[estado]}
              </option>
            ))}
          </CampoSelect>
          <CampoSelect etiqueta="Plan" value={filtros.planId} onChange={(e) => cambiar('planId', e.target.value)}>
            <option value="">Todos</option>
            {opciones.planes.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.nombre}
              </option>
            ))}
          </CampoSelect>
          <CampoSelect etiqueta="Nivel" value={filtros.nivel} onChange={(e) => cambiar('nivel', e.target.value)}>
            <option value="">Todos</option>
            {NIVELES.map((nivel) => (
              <option key={nivel} value={nivel}>
                {NOMBRE_NIVEL[nivel]}
              </option>
            ))}
          </CampoSelect>
          <CampoSelect etiqueta="Horario" value={filtros.claseId} onChange={(e) => cambiar('claseId', e.target.value)}>
            <option value="">Todos</option>
            {opciones.horarios.map((horario) => (
              <option key={horario.id} value={horario.id}>
                {horario.etiqueta}
              </option>
            ))}
          </CampoSelect>
        </div>
        {hayFiltros ? (
          <div className="flex justify-end">
            <button
              type="button"
              className={ESTILO_BOTON.secundario}
              onClick={() => setFiltros({ mes: mesEnCurso, ...SIN_FILTROS })}
            >
              Quitar filtros
            </button>
          </div>
        ) : null}
      </form>

      {listado ? (
        <div aria-busy={actualizando} className="flex flex-col gap-4">
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar el listado. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <p role="status" className="text-noche">
            {actualizando
              ? 'Actualizando…'
              : `Mensualidades de ${formatearMes(listado.mes)}. Hoy es ${formatearFechaCalendario(listado.hoy)}.`}
          </p>

          <dl aria-label="Totales por estado" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {ESTADOS_MENSUALIDAD.map((estado, indice) => (
              <Total key={estado} estado={estado} cantidad={listado.totales[estado]} indice={indice} />
            ))}
          </dl>

          {filtros.mes === mesEnCurso ? <ListasAparte /> : null}

          {listado.hayMas ? (
            <Aviso>
              Hay más de 500 alumnos con estos filtros y se muestran los primeros 500. Usa los filtros para acotar la
              lista.
            </Aviso>
          ) : null}

          {listado.alumnos.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">
              {hayFiltros ? 'Ningún alumno cumple estos filtros.' : 'No hay mensualidades en este mes.'}
            </p>
          ) : (
            <ul aria-label="Alumnos" className="flex flex-col gap-3">
              {listado.alumnos.map((fila, indice) => (
                <li key={fila.alumnoId} className="animate-entrar" style={retrasoEscalonado(indice)}>
                  <TarjetaDeMensualidad fila={fila} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>No se pudo cargar el listado. {mensajeGeneral(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando las mensualidades…" />
      )}
    </div>
  );
}

function Total({ estado, cantidad, indice }: { estado: EstadoMensualidad; cantidad: number; indice: number }) {
  return (
    <div className="tarjeta animate-entrar p-4" style={retrasoEscalonado(indice)}>
      <dt>
        <Insignia color={COLOR_ESTADO_MENSUALIDAD[estado]}>{ETIQUETA_ESTADO_MENSUALIDAD[estado]}</Insignia>
      </dt>
      <dd className="mt-2 text-3xl font-extrabold tabular-nums text-noche">{cantidad}</dd>
    </div>
  );
}

function textoDeSiguiente(siguiente: NonNullable<FilaDelListadoMensualidades['siguiente']>): string {
  return `${formatearMes(siguiente.mes)}: ${siguiente.estado === 'PAGADA' ? 'pagada' : 'pago por verificar'}`;
}

/**
 * Un alumno del listado: una tarjeta que es el enlace a su ficha. En PC se ve como una fila de tres columnas (alumno, mensualidad, estado y
 * acción) y en el celular se apila. El orden de los textos en el DOM es el mismo en los dos anchos.
 */
function TarjetaDeMensualidad({ fila }: { fila: FilaDelListadoMensualidades }) {
  const { mensualidad } = fila;
  return (
    <Link
      to={`/panel/alumnos/${encodeURIComponent(fila.alumnoId)}`}
      className="tarjeta elevar flex flex-col gap-2 p-4 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo sm:p-5 lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto] lg:items-center lg:gap-x-6 lg:gap-y-1"
    >
      <span className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4 lg:contents">
        <span className="min-w-0 lg:col-start-1 lg:row-span-2">
          <span className="titulo-tarjeta block break-words">
            {fila.apellidos}, {fila.nombres}
          </span>
          <span className="block text-pizarra">
            Nivel {NOMBRE_NIVEL[fila.nivel]} · {mensualidad.plan.nombre}
          </span>
        </span>
        <span className="lg:col-start-3 lg:justify-self-end">
          <Insignia color={COLOR_ESTADO_MENSUALIDAD[fila.estado]}>{ETIQUETA_ESTADO_MENSUALIDAD[fila.estado]}</Insignia>
        </span>
      </span>
      <span className="block min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <span className="block text-sm tabular-nums text-noche">
          Mensualidad de {formatearMes(mensualidad.mes)} ·{' '}
          {textoDeClasesUsadas(mensualidad.clasesUsadas, mensualidad.clasesTotales)}
        </span>
        {mensualidad.clases.length > 0 ? (
          <span className="mt-1 block text-sm tabular-nums text-pizarra">
            {mensualidad.clases.map((clase) => textoDeClase(clase)).join(' · ')}
          </span>
        ) : null}
        {fila.siguiente ? (
          <span className="mt-1 block text-sm text-noche">Mes siguiente, {textoDeSiguiente(fila.siguiente)}</span>
        ) : null}
        {fila.pagadoHasta !== null || fila.proximoInicio !== null ? (
          <span className="mt-1 block text-sm font-medium tabular-nums text-noche">
            {fila.pagadoHasta !== null ? `Pagado hasta el ${formatearFechaCalendario(fila.pagadoHasta)}` : null}
            {fila.pagadoHasta !== null && fila.proximoInicio !== null ? ' · ' : null}
            {fila.proximoInicio !== null
              ? `Próximo mes pagado desde el ${formatearFechaCalendario(fila.proximoInicio)}`
              : null}
          </span>
        ) : null}
      </span>
      <span className="mt-1 block text-sm font-semibold text-aqua-profundo lg:col-start-3 lg:row-start-2 lg:mt-0 lg:justify-self-end">
        Ver alumno y renovar →
      </span>
    </Link>
  );
}
