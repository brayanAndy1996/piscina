import {
  ALUMNOS_POR_PAGINA,
  type Bloque,
  type DiaSemana,
  horaFinDe,
  type ListaAlumnos,
  NIVELES,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  textoDeLaListaSchema,
} from '@aquagestion/contratos';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  CampoTexto,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  ESTILO_SEGMENTADO,
  estiloSegmento,
  Insignia,
} from '../../componentes/ui';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { capitalizar, formatearMes } from '../../lib/fechas';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { DialogoDescargarCarnets } from '../carnet/DialogoDescargarCarnets';
import { ConsumoDeAlumnos } from '../limite-alumnos/ConsumoDeAlumnos';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import type { AvisoDeLaLista } from './AccionesDeLaFila';
import { FilaDeAlumno } from './FilaDeAlumno';
import { FiltrosDeLaLista } from './FiltrosDeLaLista';
import {
  aParametros,
  consultaDe,
  esVistaPorClase,
  type FiltrosDeLaLista as Filtros,
  hayFiltros,
  leerFiltros,
  SIN_FILTROS,
  sinFiltrosDeLaClase,
} from './filtros';
import { useClasesDeLaLista, useClavesListaAlumnos, useListaAlumnos } from './hooks';

const AYUDA_DE_LA_BUSQUEDA = 'Escribe al menos 2 letras o los 8 dígitos del DNI.';

/** El título de la vista por clase: «Alumnos de la clase Básico del lunes de 18:00 a 19:00 · Noviembre de 2026» (criterio 30). */
function tituloDeLaClase(clase: NonNullable<ListaAlumnos['clase']>, mes: string): string {
  return `Alumnos de la clase ${NOMBRE_NIVEL[clase.nivel]} del ${NOMBRE_DIA[clase.diaSemana].toLowerCase()} de ${clase.horaInicio} a ${clase.horaFin} · ${capitalizar(formatearMes(mes))}`;
}

/** La vista por día y hora sin una clase (038b, criterio 39): el grupo sin entrenador de un nivel o toda la hora. */
function tituloDeLaHora(dia: string, hora: string, grupo: string, mes: string): string {
  const nombreDelDia = NOMBRE_DIA[Number(dia) as DiaSemana].toLowerCase();
  const donde = `del ${nombreDelDia} de ${hora} a ${horaFinDe(hora as Bloque)} · ${capitalizar(formatearMes(mes))}`;
  const nivel = NIVELES.find((candidato) => candidato === grupo);
  return nivel ? `Alumnos de ${NOMBRE_NIVEL[nivel]} ${donde} · ${SIN_ENTRENADOR}` : `Alumnos ${donde}`;
}

/**
 * `/panel/alumnos`: la lista de alumnos de la academia, de 50 en 50 y por apellidos, con búsqueda por DNI o nombre, filtros y el menú «Acciones» de cada
 * fila (spec 025a, criterios 15 a 21; HU-13). Reemplaza a la pantalla de búsqueda «Alumnos y carnets» (P12). `ADMIN` y `SECRETARIA` (`VER_CARNET` con
 * alcance `TODO`). El texto buscado va en el cuerpo de un `POST` y vive solo en la memoria de la página: nunca en la dirección. Los filtros y la página
 * sí van en la dirección, para que «volver» desde la ficha conserve la vista. La 025b suma la vista por clase (`?clase={id}&mes=siguiente`, criterio 30; P16):
 * las personas con cupo en esa clase en el mes en curso o el siguiente, con la insignia «Pago pendiente» y las inscripciones nuevas sin carnet.
 */
export function PaginaAlumnos() {
  return (
    <RequierePermiso permiso="VER_CARNET" alcance="TODO">
      <ContenidoAlumnos />
    </RequierePermiso>
  );
}

function ContenidoAlumnos() {
  const [parametros, setParametros] = useSearchParams();
  const filtros = useMemo(() => leerFiltros(parametros), [parametros]);
  const [texto, setTexto] = useState('');
  const [textoAplicado, setTextoAplicado] = useState<string | null>(null);
  const [errorDelTexto, setErrorDelTexto] = useState<string | undefined>(undefined);
  const [aviso, setAviso] = useState<AvisoDeLaLista | null>(null);
  const encabezadoDeLaLista = useRef<HTMLDivElement>(null);
  const [descargando, setDescargando] = useState(false);
  // Un 401 o un 403 de «Descargar carnets» (047b, criterio 41) también vacía la lista de atrás, aunque su consulta todavía no lo sepa.
  const [rechazo, setRechazo] = useState<401 | 403 | null>(null);
  const cliente = useQueryClient();
  const clavesDeLaLista = useClavesListaAlumnos();
  const quedarSinAcceso = (estado: 401 | 403) => {
    setDescargando(false);
    setAviso(null);
    setRechazo(estado);
    void cliente.resetQueries({ queryKey: clavesDeLaLista.todas });
  };

  const consulta = useListaAlumnos(consultaDe(filtros, textoAplicado));
  const clasesConsulta = useClasesDeLaLista();
  useAlPerderSesion(consulta.error, clasesConsulta.error);
  // Lo último que llegó bien: un error al pedir otra página no borra la lista, la deja con un aviso.
  const [ultima, setUltima] = useState<ListaAlumnos | null>(null);
  if (consulta.data && consulta.data !== ultima) setUltima(consulta.data);
  // El 400 de la API: si solo falla el texto, se dice en su campo y se conservan los filtros; cualquier otro 400 (una dirección manipulada) los reinicia.
  const falla400 = esErrorDeApi(consulta.error, 400) ? consulta.error : null;
  const erroresDelCampo = falla400 ? erroresPorCampo(falla400) : [];
  const errorDelTextoDeLaApi = erroresDelCampo.find((error) => error.campo === 'texto')?.mensaje;
  const soloFallaElTexto = erroresDelCampo.length > 0 && erroresDelCampo.every((error) => error.campo === 'texto');
  // Ante un 403 o un 401 no queda ninguna lista a la vista: ni la que TanStack Query conserva de la misma consulta ni la guardada. Con el 400 del
  // texto tampoco: la lista anterior no es la de esta búsqueda y quedaría bajo el error del campo.
  const sinPermiso = rechazo === 403 || esErrorDeApi(consulta.error, 403);
  const sinAcceso = rechazo !== null || sinPermiso || esErrorDeApi(consulta.error, 401);
  const lista = sinAcceso || soloFallaElTexto ? null : (consulta.data ?? (consulta.isError ? ultima : null));
  const actualizando = lista !== null && (consulta.isPlaceholderData || (consulta.isFetching && !consulta.isError));

  // La vista por clase solo se dibuja con lo que respondió la consulta de ahora: durante la espera, la respuesta anterior (de otra vista) no se toma por ella.
  const vistaPorClase = esVistaPorClase(filtros);
  const respuestaDeAhora = lista !== null && consulta.data === lista && !consulta.isPlaceholderData;
  const claseNoEncontrada = filtros.clase !== '' && respuestaDeAhora && lista.clase === null;

  const irA = (siguientes: Filtros, reemplazar = false) =>
    setParametros(aParametros(siguientes), { replace: reemplazar });

  // Una dirección manipulada que la API rechaza (un 400 por un filtro) vuelve a «Todos» y a la página 1; si solo falla el texto, se dice en su campo
  // y los filtros se quedan (con «Quitar búsqueda» a mano para salir).
  useEffect(() => {
    if (!falla400 || soloFallaElTexto) return;
    if (hayFiltros(filtros) || esVistaPorClase(filtros) || filtros.pagina !== 1)
      setParametros(aParametros(SIN_FILTROS), { replace: true });
    // Solo reacciona a una falla nueva: `filtros` y `setParametros` cambian con cada vuelta a «Todos».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [falla400]);

  // Una página más allá de la última (por ejemplo, tras quitar alumnos con un filtro) vuelve a la última que existe.
  const ultimaPagina = lista ? Math.max(1, Math.ceil(lista.total / ALUMNOS_POR_PAGINA)) : 1;
  const mostrandoLaConsulta = lista !== null && consulta.data === lista;
  useEffect(() => {
    if (mostrandoLaConsulta && lista.alumnos.length === 0 && lista.total > 0 && filtros.pagina > ultimaPagina) {
      setParametros(aParametros({ ...filtros, pagina: ultimaPagina }), { replace: true });
    }
  }, [mostrandoLaConsulta, lista, filtros, ultimaPagina, setParametros]);

  const buscar = (evento: FormEvent) => {
    evento.preventDefault();
    const validado = textoDeLaListaSchema.safeParse(texto);
    if (!validado.success) {
      setErrorDelTexto(AYUDA_DE_LA_BUSQUEDA);
      return;
    }
    setErrorDelTexto(undefined);
    setAviso(null);
    setTextoAplicado(validado.data ?? null);
    if (filtros.pagina !== 1) irA({ ...filtros, pagina: 1 });
  };
  const quitarBusqueda = () => {
    setTexto('');
    setErrorDelTexto(undefined);
    setTextoAplicado(null);
    if (filtros.pagina !== 1) irA({ ...filtros, pagina: 1 });
  };
  const cambiarFiltro = (campo: 'estado' | 'nivel' | 'mensualidad' | 'foto', valor: string) => {
    setAviso(null);
    irA({ ...filtros, [campo]: valor, pagina: 1 });
  };
  const cambiarClase = (vista: Pick<Filtros, 'clase' | 'dia' | 'hora' | 'grupo'>) => {
    setAviso(null);
    irA({ ...filtros, ...vista, mes: '', pagina: 1 });
  };
  const cambiarMes = (mes: '' | 'siguiente') => {
    setAviso(null);
    irA({ ...filtros, mes, pagina: 1 });
  };
  const irAPagina = (pagina: number) => {
    irA({ ...filtros, pagina });
    encabezadoDeLaLista.current?.scrollIntoView?.({ block: 'start' });
  };

  const conBusquedaOFiltros = hayFiltros(filtros) || textoAplicado !== null;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Alumnos</h1>
      <p className="max-w-3xl text-pizarra">
        Todos los alumnos de la academia, por apellidos. Busca por DNI completo (8 dígitos) o por parte del nombre,
        filtra por estado, nivel, mensualidad o foto, y usa «Acciones» para ver el carnet, renovar o abrir su ficha.
        Elige una clase para ver quiénes tienen su cupo en ella.
      </p>
      <ConsumoDeAlumnos />
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => setDescargando(true)} className={ESTILO_BOTON.secundario}>
          Descargar carnets
        </button>
        <Link to="/panel/carnets-de-entrenadores" className={ESTILO_BOTON.secundario}>
          Carnets de entrenadores
        </Link>
      </div>
      {descargando ? (
        <DialogoDescargarCarnets alCerrar={() => setDescargando(false)} alQuedarSinAcceso={quedarSinAcceso} />
      ) : null}

      <form
        role="search"
        onSubmit={buscar}
        noValidate
        className="seccion flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:p-6"
      >
        <div className="sm:flex-1">
          <CampoTexto
            etiqueta="Buscar por DNI o nombre"
            autoComplete="off"
            ayuda={AYUDA_DE_LA_BUSQUEDA}
            error={errorDelTexto ?? errorDelTextoDeLaApi}
            value={texto}
            onChange={(evento) => {
              setTexto(evento.target.value);
              setErrorDelTexto(undefined);
            }}
          />
        </div>
        <div className="flex flex-col gap-2 sm:mt-6 sm:flex-row">
          <button type="submit" className={ESTILO_BOTON.primario}>
            Buscar
          </button>
          {textoAplicado !== null ? (
            <button type="button" onClick={quitarBusqueda} className={ESTILO_BOTON.secundario}>
              Quitar búsqueda
            </button>
          ) : null}
        </div>
      </form>

      <FiltrosDeLaLista
        filtros={filtros}
        alCambiar={cambiarFiltro}
        alQuitar={() => irA(sinFiltrosDeLaClase(filtros))}
        clases={clasesConsulta.data?.clases}
        claseDeLaLista={lista?.clase}
        alCambiarClase={cambiarClase}
      />

      {aviso ? (
        aviso.tipo === 'exito' ? (
          <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
            {aviso.texto}
          </p>
        ) : (
          <Alerta>{aviso.texto}</Alerta>
        )
      ) : null}

      {lista ? (
        <div ref={encabezadoDeLaLista} aria-busy={actualizando} className="flex scroll-mt-4 flex-col gap-4">
          {consulta.isError && !esErrorDeApi(consulta.error, 401) && !esErrorDeApi(consulta.error, 400) ? (
            <div className="flex flex-col gap-2">
              <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
              <button
                type="button"
                onClick={() => void consulta.refetch()}
                className={`${ESTILO_BOTON.secundario} self-start`}
              >
                Volver a intentar
              </button>
            </div>
          ) : null}
          {filtros.clase !== '' && lista.clase ? (
            <CabeceraDeLaClase
              titulo={tituloDeLaClase(lista.clase, lista.mes)}
              inactiva={!lista.clase.activo}
              mesPedido={filtros.mes}
              alElegirMes={cambiarMes}
            />
          ) : filtros.dia !== '' && respuestaDeAhora ? (
            <CabeceraDeLaClase
              titulo={tituloDeLaHora(filtros.dia, filtros.hora, filtros.grupo, lista.mes)}
              inactiva={false}
              mesPedido={filtros.mes}
              alElegirMes={cambiarMes}
            />
          ) : null}
          {claseNoEncontrada ? (
            <div className="tarjeta flex flex-col items-start gap-3 p-6">
              <p className="text-noche">No encontramos esa clase.</p>
              <Link to="/panel/alumnos" className={ESTILO_BOTON.secundario}>
                Ver todos los alumnos
              </Link>
            </div>
          ) : (
            <p role="status" className="text-noche">
              {actualizando ? 'Actualizando…' : lista.total === 1 ? '1 alumno' : `${lista.total} alumnos`}
            </p>
          )}

          {claseNoEncontrada ? null : lista.alumnos.length === 0 ? (
            lista.total > 0 ? null : (
              <p className="tarjeta p-6 text-center text-pizarra">
                {conBusquedaOFiltros
                  ? 'No hay alumnos que coincidan con la búsqueda y los filtros.'
                  : vistaPorClase
                    ? filtros.clase !== ''
                      ? 'Esta clase no tiene alumnos en este mes.'
                      : 'No hay alumnos a esta hora en este mes.'
                    : 'Todavía no hay alumnos.'}
              </p>
            )
          ) : (
            <ul aria-label="Alumnos encontrados" className="flex flex-col gap-3">
              {lista.alumnos.map((alumno) => (
                <li key={alumno.id}>
                  <FilaDeAlumno alumno={alumno} alAvisar={setAviso} />
                </li>
              ))}
            </ul>
          )}

          {ultimaPagina > 1 ? (
            <nav aria-label="Páginas de la lista" className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={lista.pagina <= 1}
                onClick={() => irAPagina(lista.pagina - 1)}
                className={ESTILO_BOTON.secundario}
              >
                Anterior
              </button>
              <p className="tabular-nums text-noche">
                Página {lista.pagina} de {ultimaPagina}
              </p>
              <button
                type="button"
                disabled={lista.pagina >= ultimaPagina}
                onClick={() => irAPagina(lista.pagina + 1)}
                className={ESTILO_BOTON.secundario}
              >
                Siguiente
              </button>
            </nav>
          ) : null}
        </div>
      ) : sinPermiso ? (
        <Alerta>No tienes permiso para ver la lista de alumnos.</Alerta>
      ) : soloFallaElTexto ? null : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>No se pudo cargar la lista de alumnos. {mensajeGeneral(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando los alumnos…" />
      )}
    </div>
  );
}

/**
 * La cabecera de la vista por clase o por hora (criterio 30; 038b, criterio 39): qué se ve y el selector «Mes en curso» / «Mes siguiente». El botón marcado
 * es el de la dirección, que cambia al instante; el título, el de la respuesta.
 */
function CabeceraDeLaClase({
  titulo,
  inactiva,
  mesPedido,
  alElegirMes,
}: {
  titulo: string;
  inactiva: boolean;
  mesPedido: '' | 'siguiente';
  alElegirMes: (mes: '' | 'siguiente') => void;
}) {
  return (
    <section aria-label="Clase elegida" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="titulo-tarjeta">{titulo}</h2>
        {inactiva ? <Insignia color="gris">Inactiva</Insignia> : null}
      </div>
      <div role="group" aria-label="Mes de la clase" className={ESTILO_SEGMENTADO}>
        <button
          type="button"
          aria-pressed={mesPedido === ''}
          onClick={() => alElegirMes('')}
          className={estiloSegmento(mesPedido === '')}
        >
          Mes en curso
        </button>
        <button
          type="button"
          aria-pressed={mesPedido === 'siguiente'}
          onClick={() => alElegirMes('siguiente')}
          className={estiloSegmento(mesPedido === 'siguiente')}
        >
          Mes siguiente
        </button>
      </div>
    </section>
  );
}
