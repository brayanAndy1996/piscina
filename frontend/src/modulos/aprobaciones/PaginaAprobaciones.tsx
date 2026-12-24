import {
  NOMBRE_NIVEL,
  type PendienteDeAprobacion,
  TIPOS_DE_APROBACION,
  type TipoDeAprobacion,
  TOPE_DE_APROBACIONES,
} from '@aquagestion/contratos';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  ESTILO_SEGMENTADO,
  estiloSegmento,
  retrasoEscalonado,
} from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaHora, formatearMes } from '../../lib/fechas';
import { esErrorDeCambioDeSesion, useAlPerderSesion, useConfirmarSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { agruparPendientes } from './agrupar';
import { aprobarCambioDeNivel, confirmarPropuesta, rechazarCambioDeNivel, rechazarPropuesta } from './api';
import { DialogoConMotivo } from './DialogoConMotivo';
import { GrupoDeFotos } from './GrupoDeFotos';
import { useBandeja, useResolver } from './hooks';
import {
  avisoDeAprobacion,
  avisoDeFotosAprobadas,
  avisoDeFotosSinAprobar,
  mensajeDeResolver,
  TEXTO_SIN_PENDIENTES,
} from './mensajes';
import { nombreDelAlumno, type PendienteDeFoto, TarjetaDeAprobacion } from './TarjetaDeAprobacion';
import { VisorDeFotoPendiente } from './VisorDeFotoPendiente';

const NOMBRE_FILTRO: Readonly<Record<TipoDeAprobacion, string>> = {
  NIVEL: 'Niveles',
  EVALUACION: 'Evaluaciones',
  COMENTARIO: 'Comentarios',
  FOTO: 'Fotos',
};

const esTipo = (valor: string | null): valor is TipoDeAprobacion =>
  valor !== null && (TIPOS_DE_APROBACION as readonly string[]).includes(valor);

/**
 * `/panel/aprobaciones` (spec 041a, criterios 18, 22 a 25 y 33; 041b, criterio 48; D-43): la bandeja única con lo que envían los entrenadores, de la más antigua a
 * la más nueva, con filtros por tipo y sus totales. Las fotos seguidas del mismo alumno y entrenador van juntas. `ADMIN` y `SECRETARIA` (`APROBAR_PROPUESTAS`); la API vuelve a comprobarlo.
 */
export function PaginaAprobaciones() {
  return (
    <RequierePermiso permiso="APROBAR_PROPUESTAS">
      <ContenidoAprobaciones />
    </RequierePermiso>
  );
}

type Aprobacion = { texto: string; alumnoId: string | null };

/** Aprueba por la ruta de su tipo: el cambio de nivel, por las de la 013; lo demás, por las de la bandeja. */
async function aprobar(pendiente: PendienteDeAprobacion): Promise<Aprobacion> {
  const nombre = nombreDelAlumno(pendiente);
  if (pendiente.tipo === 'NIVEL') {
    const resultado = await aprobarCambioDeNivel(pendiente.id);
    return { texto: avisoDeAprobacion(nombre, resultado.alumno.nivel), alumnoId: resultado.alumno.id };
  }
  if (pendiente.tipo === 'EVALUACION') {
    await confirmarPropuesta('evaluaciones', pendiente.id);
    const mes = formatearMes(pendiente.evaluacion.mes);
    return {
      texto: `Aprobaste la evaluación de ${mes} de ${nombre}. La familia ya la ve.`,
      alumnoId: pendiente.alumno.id,
    };
  }
  if (pendiente.tipo === 'FOTO') {
    await confirmarPropuesta('fotos', pendiente.id);
    return { texto: `Aprobaste la foto de ${nombre}. La familia ya la ve.`, alumnoId: pendiente.alumno.id };
  }
  await confirmarPropuesta('comentarios', pendiente.id);
  return { texto: `Aprobaste el comentario sobre ${nombre}. La familia ya lo ve.`, alumnoId: pendiente.alumno.id };
}

/** Lo que pasó con «Aprobar las {n}»: cuántas sí y cuáles no, con su motivo (041b, criterio 48). */
interface ResultadoDeLote {
  nombre: string;
  alumnoId: string;
  total: number;
  aprobadas: number;
  fallos: { foto: PendienteDeFoto; posicion: number; error: unknown }[];
}

function ContenidoAprobaciones() {
  const [parametros, setParametros] = useSearchParams();
  const valor = parametros.get('tipo');
  const tipo = esTipo(valor) ? valor : null;
  const consulta = useBandeja(tipo);
  const resolver = useResolver(aprobar);
  const confirmarSesion = useConfirmarSesion();
  const [avance, setAvance] = useState<{ clave: string; texto: string } | null>(null);
  // Las fotos se aprueban una por una, cada una con su petición (DT-9); si la sesión deja de valer, se corta.
  const lote = useResolver(async ({ clave, fotos }: { clave: string; fotos: readonly PendienteDeFoto[] }) => {
    const [primera] = fotos;
    if (!primera) throw new Error('No hay fotos por aprobar.');
    const resultado: ResultadoDeLote = {
      nombre: nombreDelAlumno(primera),
      alumnoId: primera.alumno.id,
      total: fotos.length,
      aprobadas: 0,
      fallos: [],
    };
    for (const [indice, foto] of fotos.entries()) {
      setAvance({ clave, texto: `Aprobando ${indice + 1} de ${fotos.length}…` });
      try {
        if (indice > 0) await confirmarSesion();
        await confirmarPropuesta('fotos', foto.id);
        resultado.aprobadas += 1;
      } catch (error) {
        if (esErrorDeApi(error, 401) || esErrorDeCambioDeSesion(error)) throw error;
        resultado.fallos.push({ foto, posicion: indice + 1, error });
      }
    }
    return resultado;
  });
  useAlPerderSesion(consulta.error, resolver.error, lote.error);
  const ocupado = resolver.isPending || lote.isPending;
  const [resultadoDeLote, setResultadoDeLote] = useState<ResultadoDeLote | null>(null);
  // El botón del lote desaparece con sus fotos: el foco pasa a lo que pasó, que así queda a la vista.
  const avisoDelLote = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (resultadoDeLote) avisoDelLote.current?.focus();
  }, [resultadoDeLote]);
  const [rechazando, setRechazando] = useState<PendienteDeAprobacion | null>(null);
  const [hecho, setHecho] = useState<Aprobacion | null>(null);
  const [viendo, setViendo] = useState<PendienteDeFoto | null>(null);
  // Se guarda al hacer clic: si la bandeja se recarga y la tarjeta desaparece, el aviso de error conserva de quién era.
  const [intento, setIntento] = useState<PendienteDeAprobacion | null>(null);
  const bandeja = consulta.data;
  // Al cambiar de filtro, la lista anterior no se muestra como si fuera del nuevo; los totales sí se conservan.
  const cargandoFiltro = consulta.isPlaceholderData;

  /** Antes de cada resolución: se borra lo que se avisó de la anterior. */
  const limpiarAvisos = () => {
    setHecho(null);
    setResultadoDeLote(null);
    resolver.reset();
  };

  const elegirFiltro = (nuevo: TipoDeAprobacion | null) => {
    limpiarAvisos();
    setParametros(nuevo ? { tipo: nuevo } : {}, { replace: true });
  };

  const alAprobar = (pendiente: PendienteDeAprobacion) => {
    if (ocupado) return;
    limpiarAvisos();
    setIntento(pendiente);
    resolver.mutate(pendiente, { onSuccess: setHecho });
  };

  const alAprobarTodas = (clave: string, fotos: readonly PendienteDeFoto[]) => {
    if (ocupado) return;
    limpiarAvisos();
    lote.mutate({ clave, fotos }, { onSuccess: setResultadoDeLote, onSettled: () => setAvance(null) });
  };

  const alRechazar = (pendiente: PendienteDeAprobacion) => {
    limpiarAvisos();
    setRechazando(pendiente);
  };

  const falloAlAprobar =
    resolver.isError && !esErrorDeApi(resolver.error, 401) && !esErrorDeCambioDeSesion(resolver.error);
  const total = bandeja ? TIPOS_DE_APROBACION.reduce((suma, uno) => suma + bandeja.totales[uno], 0) : null;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="titulo-pagina">Aprobaciones</h1>
        <button
          type="button"
          onClick={() => void consulta.refetch()}
          disabled={consulta.isFetching}
          className={ESTILO_BOTON.secundario}
        >
          {consulta.isFetching ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>
      <p className="text-pizarra">
        Lo que envían los entrenadores. La familia no lo ve hasta que lo apruebes. Al aprobar un cambio de nivel, las
        clases de este mes no cambian.
      </p>

      {/* En el celular los filtros bajan de línea: ninguno queda fuera de la vista. */}
      <div role="group" aria-label="Filtrar por tipo" className={`${ESTILO_SEGMENTADO} flex-wrap`}>
        {[null, ...TIPOS_DE_APROBACION].map((opcion) => {
          const cantidad = opcion === null ? total : (bandeja?.totales[opcion] ?? null);
          return (
            <button
              key={opcion ?? 'TODAS'}
              type="button"
              aria-pressed={tipo === opcion}
              onClick={() => elegirFiltro(opcion)}
              className={estiloSegmento(tipo === opcion)}
            >
              {opcion === null ? 'Todas' : NOMBRE_FILTRO[opcion]}
              {cantidad === null ? '' : ` (${cantidad})`}
            </button>
          );
        })}
      </div>

      {hecho ? (
        <div
          role="status"
          className="space-y-2 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito"
        >
          <p>{hecho.texto}</p>
          {hecho.alumnoId ? (
            <Link to={`/panel/alumnos/${encodeURIComponent(hecho.alumnoId)}`} className={ESTILO_BOTON.secundario}>
              Ir a la ficha del alumno
            </Link>
          ) : null}
        </div>
      ) : null}
      {falloAlAprobar && intento ? (
        <Alerta>{`${nombreDelAlumno(intento)}: ${mensajeDeResolver(resolver.error, intento.tipo)}`}</Alerta>
      ) : null}
      {resultadoDeLote ? (
        <div ref={avisoDelLote} tabIndex={-1} className="space-y-2 rounded-tarjeta focus:outline-none">
          {resultadoDeLote.aprobadas > 0 ? (
            <div
              role="status"
              className="space-y-2 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito"
            >
              <p>{avisoDeFotosAprobadas(resultadoDeLote.nombre, resultadoDeLote.aprobadas)}</p>
              <Link
                to={`/panel/alumnos/${encodeURIComponent(resultadoDeLote.alumnoId)}`}
                className={ESTILO_BOTON.secundario}
              >
                Ir a la ficha del alumno
              </Link>
            </div>
          ) : null}
          {resultadoDeLote.fallos.length > 0 ? (
            <div
              role="alert"
              className="space-y-1 rounded-control border border-error/30 bg-error-fondo px-3 py-2 text-sm text-error"
            >
              <p className="font-semibold">
                {avisoDeFotosSinAprobar(resultadoDeLote.nombre, resultadoDeLote.fallos.length, resultadoDeLote.total)}
              </p>
              <ul className="list-disc space-y-1 pl-5">
                {resultadoDeLote.fallos.map(({ foto, posicion, error }) => (
                  <li key={foto.id}>
                    Foto {posicion} ({formatearFechaHora(foto.creadaEn)}): {mensajeDeResolver(error, 'FOTO')}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {bandeja && !cargandoFiltro ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {bandeja.pendientes.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">{TEXTO_SIN_PENDIENTES[tipo ?? 'TODAS']}</p>
          ) : (
            <ul aria-label="Propuestas por resolver" className="space-y-3">
              {agruparPendientes(bandeja.pendientes).map((entrada, indice) => (
                <li key={entrada.clave} className="tarjeta animate-entrar p-4 sm:p-5" style={retrasoEscalonado(indice)}>
                  {entrada.fotos ? (
                    <GrupoDeFotos
                      fotos={entrada.fotos}
                      ocupado={ocupado}
                      aprobando={resolver.isPending ? (resolver.variables?.id ?? null) : null}
                      avance={avance?.clave === entrada.clave ? avance.texto : null}
                      alVer={setViendo}
                      alAprobar={alAprobar}
                      alRechazar={alRechazar}
                      alAprobarTodas={(fotos) => alAprobarTodas(entrada.clave, fotos)}
                    />
                  ) : (
                    <TarjetaDeAprobacion
                      pendiente={entrada.pendiente}
                      ocupado={ocupado}
                      aprobando={resolver.isPending && resolver.variables?.id === entrada.pendiente.id}
                      alAprobar={() => alAprobar(entrada.pendiente)}
                      alRechazar={() => alRechazar(entrada.pendiente)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {bandeja.hayMas ? (
            <p className="text-sm text-pizarra">Se muestran las {TOPE_DE_APROBACIONES} más antiguas.</p>
          ) : null}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar las aprobaciones. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando las aprobaciones…" />
      )}

      {viendo ? <VisorDeFotoPendiente foto={viendo} alCerrar={() => setViendo(null)} /> : null}
      {rechazando ? (
        <DialogoDeRechazo
          key={rechazando.id}
          pendiente={rechazando}
          alCerrar={() => setRechazando(null)}
          alRechazar={(texto) => {
            setHecho({ texto, alumnoId: null });
            setRechazando(null);
          }}
        />
      ) : null}
    </div>
  );
}

function DialogoDeRechazo({
  pendiente,
  alCerrar,
  alRechazar,
}: {
  pendiente: PendienteDeAprobacion;
  alCerrar: () => void;
  /** Con el aviso de lo que pasó, cuando la API responde 200. */
  alRechazar: (aviso: string) => void;
}) {
  const nombre = nombreDelAlumno(pendiente);
  const entrenador = `${pendiente.entrenador.nombres} ${pendiente.entrenador.apellidos}`;
  const comunes = {
    etiqueta: 'Motivo del rechazo',
    textoEnviando: 'Rechazando…',
    mensajeDeError: (error: unknown) => mensajeDeResolver(error, pendiente.tipo),
    alCerrar,
  };

  if (pendiente.tipo === 'NIVEL') {
    return (
      <DialogoConMotivo
        {...comunes}
        titulo={`Rechazar el cambio de nivel de ${nombre}`}
        descripcion={`${NOMBRE_NIVEL[pendiente.nivelActual]} → ${NOMBRE_NIVEL[pendiente.nivelPropuesto]}, recomendado por ${entrenador}. El nivel del alumno no cambia.`}
        ayuda="De 3 a 200 caracteres. Por ejemplo: «Todavía no cumple lo del nivel» o «Prefiero esperar a la próxima evaluación»."
        textoDelBoton="Rechazar la recomendación"
        enviar={(datos) => rechazarCambioDeNivel(pendiente.id, datos)}
        alTerminar={() =>
          alRechazar(
            `Rechazaste la recomendación de cambio de nivel de ${nombre}. Su nivel sigue siendo ${NOMBRE_NIVEL[pendiente.nivelActual]}.`,
          )
        }
      />
    );
  }
  if (pendiente.tipo === 'FOTO') {
    return (
      <DialogoConMotivo
        {...comunes}
        titulo={`Rechazar la foto de ${nombre}`}
        descripcion={`Foto enviada por ${entrenador} el ${formatearFechaHora(pendiente.creadaEn)}. La familia no la verá y la foto se borra: no se puede deshacer.`}
        ayuda="De 3 a 200 caracteres. Lo leerá el entrenador."
        textoDelBoton="Rechazar la foto"
        enviar={(datos) => rechazarPropuesta('fotos', pendiente.id, datos)}
        alTerminar={() => alRechazar(`Rechazaste la foto de ${nombre}. El entrenador verá el motivo.`)}
      />
    );
  }
  const esEvaluacion = pendiente.tipo === 'EVALUACION';
  const titulo = esEvaluacion ? `Rechazar la evaluación de ${nombre}` : `Rechazar el comentario sobre ${nombre}`;
  return (
    <DialogoConMotivo
      {...comunes}
      titulo={titulo}
      descripcion={
        esEvaluacion
          ? `Evaluación de ${formatearMes(pendiente.evaluacion.mes)}, enviada por ${entrenador}. Lo que hoy ve la familia no cambia.`
          : `Comentario de ${entrenador}. La familia no lo verá.`
      }
      ayuda="De 3 a 200 caracteres. Lo leerá el entrenador."
      textoDelBoton={esEvaluacion ? 'Rechazar la evaluación' : 'Rechazar el comentario'}
      enviar={(datos) => rechazarPropuesta(esEvaluacion ? 'evaluaciones' : 'comentarios', pendiente.id, datos)}
      alTerminar={() =>
        alRechazar(
          esEvaluacion
            ? `Rechazaste la evaluación de ${nombre}. El entrenador verá el motivo.`
            : `Rechazaste el comentario sobre ${nombre}. El entrenador verá el motivo.`,
        )
      }
    />
  );
}
