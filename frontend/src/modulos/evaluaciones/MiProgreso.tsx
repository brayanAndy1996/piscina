import { esErrorDeApi } from '../../api/cliente';
import { Alerta } from '../../componentes/ui';
import { MisComentarios } from '../comentarios/MisComentarios';
import { useAlPerderSesion } from '../sesion/hooks';
import { CargaDelProgreso } from './CargaDelProgreso';
import { mensajeDeMiProgreso, TEXTO_SIN_EVALUACIONES_ALUMNO } from './etiquetas';
import { useMiProgreso } from './hooks';
import { SeccionProgreso } from './SeccionProgreso';

/**
 * «Mi progreso» del panel del alumno y del apoderado (spec 013, criterio 28; D-08, D-13, D-14): el nivel general, el de cada estilo y la evolución mes a
 * mes con el nombre del entrenador, y los comentarios confirmados (041a, criterio 34). Solo lectura: sin campos ni botones. No pide ningún id (la API usa la sesión) y no muestra las recomendaciones en
 * trámite (DR-8): la API solo da lo confirmado.
 */
export function MiProgreso() {
  const consulta = useMiProgreso();
  useAlPerderSesion(consulta.error);
  const progreso = consulta.data;

  if (!progreso) {
    return (
      <CargaDelProgreso
        titulo="Mi progreso"
        cargando="tu progreso"
        error={consulta.error}
        mensaje={mensajeDeMiProgreso}
        reintentar={() => void consulta.refetch()}
      />
    );
  }
  return (
    <SeccionProgreso
      titulo="Mi progreso"
      nivel={progreso.nivel}
      estilos={progreso.estilos}
      evaluaciones={progreso.evaluaciones}
      sinEvaluaciones={TEXTO_SIN_EVALUACIONES_ALUMNO}
      barraDeNivel
      alFinal={<MisComentarios />}
      aviso={
        consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
          <Alerta>No pudimos actualizar tu progreso. Lo que ves puede estar desactualizado.</Alerta>
        ) : null
      }
    />
  );
}
