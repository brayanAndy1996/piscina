import { NOMBRE_NIVEL, type ProgresoDelEntrenador as Progreso } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { formatearMes, mesActualEnLima } from '../../lib/fechas';
import { alcanceDe } from '../../lib/permisos';
import { EstadoDePropuesta } from '../aprobaciones/EstadoDePropuesta';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { CargaDelProgreso } from './CargaDelProgreso';
import { DialogoRecomendarNivel, type RecomendacionInicial } from './DialogoRecomendarNivel';
import { mensajeDelProgreso, TEXTO_SIN_EVALUACIONES } from './etiquetas';
import { useProgresoDelEntrenador } from './hooks';
import { DatosDeLaEvaluacion, SeccionProgreso } from './SeccionProgreso';

/**
 * La sección «Progreso» de la ficha del entrenador (`/panel/mis-alumnos/{id}`; spec 013, criterio 27, y 041a, criterios 27 y 32; HU-21, RN-18, D-43): el nivel
 * general, los cuatro estilos, las evaluaciones confirmadas por mes y lo que él envió, con su estado: la evaluación del mes («Pendiente» o «Rechazada:
 * {motivo}», con «Corregir y enviar de nuevo») y su recomendación de cambio de nivel. De otro entrenador solo se sabe que hay un cambio de nivel pendiente y a
 * qué nivel, y por eso no se ofrece recomendar. El mes sale de la API (`mesEnCurso`), nunca del reloj del navegador. Las acciones se muestran según la matriz
 * de permisos (`EDITAR_RENDIMIENTO` con alcance `CON_APROBACION`); la API vuelve a comprobarlo. Un error del progreso no afecta al resto de la ficha.
 */
export function ProgresoDelEntrenador({ alumnoId }: { alumnoId: string }) {
  const usuario = useUsuario();
  // Cómo se llegó a la ficha viaja a la evaluación, para que al volver «Volver» lleve al mismo lugar.
  const estadoDeLaFicha: unknown = useLocation().state;
  const consulta = useProgresoDelEntrenador(alumnoId);
  useAlPerderSesion(consulta.error);
  const [dialogo, setDialogo] = useState<{ inicial?: RecomendacionInicial } | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const progreso = consulta.data;
  const puedeEnviar = alcanceDe(usuario.rol, 'EDITAR_RENDIMIENTO') === 'CON_APROBACION';

  if (!progreso) {
    return (
      <CargaDelProgreso
        titulo="Progreso"
        cargando="el progreso"
        error={consulta.error}
        mensaje={mensajeDelProgreso}
        reintentar={() => void consulta.refetch()}
      />
    );
  }

  const mes = formatearMes(progreso.mesEnCurso);
  const nombre = `${progreso.alumno.nombres} ${progreso.alumno.apellidos}`;
  const { recomendacion, pendienteDeOtro, miEvaluacionDelMes: mia } = progreso;
  const puedeRecomendar = puedeEnviar && recomendacion?.estado !== 'PENDIENTE' && pendienteDeOtro === null;
  const rutaEvaluacion = `/panel/mis-alumnos/${encodeURIComponent(alumnoId)}/evaluacion`;
  const abrirDialogo = (inicial?: RecomendacionInicial) => {
    setHecho(null);
    setDialogo(inicial ? { inicial } : {});
  };
  // «Corregir y enviar de nuevo» es para una rechazada de este mes (041a, criterio 32).
  const reenviable =
    puedeRecomendar &&
    recomendacion?.estado === 'RECHAZADA' &&
    mesActualEnLima(new Date(recomendacion.creadaEn)) === progreso.mesEnCurso;

  return (
    <>
      <SeccionProgreso
        titulo="Progreso"
        nivel={progreso.alumno.nivel}
        estilos={progreso.estilos}
        evaluaciones={progreso.evaluaciones}
        recomendaciones={
          recomendacion
            ? [
                {
                  ...recomendacion,
                  accion: reenviable ? (
                    <button
                      type="button"
                      aria-label="Corregir y enviar de nuevo el cambio de nivel"
                      onClick={() =>
                        abrirDialogo({
                          nivelPropuesto: recomendacion.nivelPropuesto,
                          motivo: recomendacion.motivo,
                        })
                      }
                      className={ESTILO_BOTON.secundario}
                    >
                      Corregir y enviar de nuevo
                    </button>
                  ) : null,
                },
              ]
            : []
        }
        sinEvaluaciones={TEXTO_SIN_EVALUACIONES}
        aviso={
          <>
            {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
              <Alerta>No pudimos actualizar el progreso. Lo que ves puede estar desactualizado.</Alerta>
            ) : null}
            {hecho ? (
              <p
                role="status"
                className="rounded-control border border-exito/30 bg-exito-fondo p-3 font-medium text-exito"
              >
                {hecho}
              </p>
            ) : null}
          </>
        }
        propuestas={
          <>
            {mia && mia.estado !== 'CONFIRMADA' ? (
              <MiEvaluacion
                evaluacion={mia}
                puedeEnviar={puedeEnviar}
                rutaEvaluacion={rutaEvaluacion}
                estadoDeLaFicha={estadoDeLaFicha}
              />
            ) : null}
            {pendienteDeOtro ? (
              <p className="rounded-control border border-informacion/30 bg-informacion-fondo p-3 text-noche">
                Otro entrenador propuso pasar a {NOMBRE_NIVEL[pendienteDeOtro.nivelPropuesto]} y está pendiente. Cuando
                recepción lo resuelva podrás recomendar otro cambio.
              </p>
            ) : null}
          </>
        }
        acciones={
          puedeEnviar ? (
            <>
              {mia?.estado === 'RECHAZADA' ? null : (
                <Link to={rutaEvaluacion} state={estadoDeLaFicha} className={ESTILO_BOTON.primario}>
                  {mia ? `Corregir la evaluación de ${mes}` : `Evaluar ${mes}`}
                </Link>
              )}
              {puedeRecomendar ? (
                <button type="button" onClick={() => abrirDialogo()} className={ESTILO_BOTON.secundario}>
                  Recomendar cambio de nivel
                </button>
              ) : null}
            </>
          ) : null
        }
      />
      {dialogo ? (
        <DialogoRecomendarNivel
          alumnoId={alumnoId}
          nombre={nombre}
          nivelActual={progreso.alumno.nivel}
          {...(dialogo.inicial ? { inicial: dialogo.inicial } : {})}
          alCerrar={() => setDialogo(null)}
          alRecomendar={() => {
            setDialogo(null);
            setHecho('Enviamos tu recomendación a recepción. El nivel de este alumno cambia solo si la aprueban.');
          }}
        />
      ) : null}
    </>
  );
}

interface PropiedadesMiEvaluacion {
  evaluacion: NonNullable<Progreso['miEvaluacionDelMes']>;
  puedeEnviar: boolean;
  rutaEvaluacion: string;
  estadoDeLaFicha: unknown;
}

/** La evaluación del mes que el entrenador envió y todavía no está confirmada, o que se rechazó, con lo que envió. */
function MiEvaluacion({ evaluacion, puedeEnviar, rutaEvaluacion, estadoDeLaFicha }: PropiedadesMiEvaluacion) {
  const titulo = `Tu evaluación de ${formatearMes(evaluacion.mes)}`;
  return (
    <section aria-label={titulo} className="space-y-2 rounded-control border border-separador bg-suave p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="titulo-tarjeta">{titulo}</h3>
        <EstadoDePropuesta estado={evaluacion.estado} motivo={evaluacion.motivoRechazo} />
      </div>
      <DatosDeLaEvaluacion evaluacion={evaluacion} />
      {evaluacion.estado === 'PENDIENTE' ? (
        <p className="text-sm text-pizarra">La familia no la ve hasta que recepción la confirme.</p>
      ) : null}
      {evaluacion.estado === 'RECHAZADA' && puedeEnviar ? (
        <Link
          to={rutaEvaluacion}
          state={estadoDeLaFicha}
          aria-label={`Corregir y enviar de nuevo la evaluación de ${formatearMes(evaluacion.mes)}`}
          className={ESTILO_BOTON.primario}
        >
          Corregir y enviar de nuevo
        </Link>
      ) : null}
    </section>
  );
}
