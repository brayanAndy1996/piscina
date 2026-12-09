import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { formatearMes } from '../../lib/fechas';
import { alcanceDe } from '../../lib/permisos';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { CargaDelProgreso } from './CargaDelProgreso';
import { DialogoRecomendarNivel } from './DialogoRecomendarNivel';
import { mensajeDelProgreso, TEXTO_SIN_EVALUACIONES } from './etiquetas';
import { useProgresoDelEntrenador } from './hooks';
import { SeccionProgreso } from './SeccionProgreso';

/**
 * La sección «Progreso» de la ficha del entrenador (`/panel/mis-alumnos/{id}`; spec 013, criterio 27; HU-21, RN-18): el nivel general, los cuatro estilos,
 * la recomendación más reciente y las evaluaciones por mes, con «Evaluar {mes}» (o «Corregir la evaluación de {mes}») y «Recomendar cambio de nivel»
 * (no aparece con una recomendación pendiente). El mes sale de la API (`mesEnCurso`), nunca del reloj del navegador. Las acciones se muestran según la
 * matriz de permisos (`EDITAR_RENDIMIENTO` con alcance `SUS_ALUMNOS`); la API vuelve a comprobarlo. Un error del progreso no afecta al resto de la ficha.
 */
export function ProgresoDelEntrenador({ alumnoId }: { alumnoId: string }) {
  const usuario = useUsuario();
  const consulta = useProgresoDelEntrenador(alumnoId);
  useAlPerderSesion(consulta.error);
  const [dialogo, setDialogo] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  const progreso = consulta.data;
  const puedeEvaluar = alcanceDe(usuario.rol, 'EDITAR_RENDIMIENTO') === 'SUS_ALUMNOS';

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
  const pendiente = progreso.recomendacion?.estado === 'PENDIENTE';

  return (
    <>
      <SeccionProgreso
        titulo="Progreso"
        nivel={progreso.alumno.nivel}
        estilos={progreso.estilos}
        evaluaciones={progreso.evaluaciones}
        recomendaciones={progreso.recomendacion ? [progreso.recomendacion] : []}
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
        acciones={
          puedeEvaluar ? (
            <>
              <Link
                to={`/panel/mis-alumnos/${encodeURIComponent(alumnoId)}/evaluacion`}
                className={ESTILO_BOTON.primario}
              >
                {progreso.miEvaluacionDelMes ? `Corregir la evaluación de ${mes}` : `Evaluar ${mes}`}
              </Link>
              {pendiente ? null : (
                <button
                  type="button"
                  onClick={() => {
                    setHecho(null);
                    setDialogo(true);
                  }}
                  className={ESTILO_BOTON.secundario}
                >
                  Recomendar cambio de nivel
                </button>
              )}
            </>
          ) : null
        }
      />
      {dialogo ? (
        <DialogoRecomendarNivel
          alumnoId={alumnoId}
          nombre={nombre}
          nivelActual={progreso.alumno.nivel}
          alCerrar={() => setDialogo(false)}
          alRecomendar={() => {
            setDialogo(false);
            setHecho('Enviamos tu recomendación a recepción. El nivel de este alumno cambia solo si la aprueban.');
          }}
        />
      ) : null}
    </>
  );
}
