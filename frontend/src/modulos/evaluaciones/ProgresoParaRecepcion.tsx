import { esErrorDeApi } from '../../api/cliente';
import { Alerta } from '../../componentes/ui';
import { useAlPerderSesion } from '../sesion/hooks';
import { CargaDelProgreso } from './CargaDelProgreso';
import { mensajeDelProgresoDelPersonal, TEXTO_SIN_EVALUACIONES } from './etiquetas';
import { useProgresoDelPersonal } from './hooks';
import { SeccionProgreso } from './SeccionProgreso';

/**
 * La sección «Progreso» de `/panel/alumnos/{id}` para quien tiene `VER_FICHA_ALUMNO` con alcance `TODO` (spec 013, criterio 29; DR-9): el nivel, los
 * estilos, las evaluaciones y las recomendaciones con quién las hizo y quién las resolvió. Solo lectura. Un error del progreso no afecta al resto de la página.
 */
export function ProgresoParaRecepcion({ alumnoId }: { alumnoId: string }) {
  const consulta = useProgresoDelPersonal(alumnoId);
  useAlPerderSesion(consulta.error);
  const progreso = consulta.data;

  if (!progreso) {
    return (
      <CargaDelProgreso
        titulo="Progreso"
        cargando="el progreso"
        error={consulta.error}
        mensaje={mensajeDelProgresoDelPersonal}
        reintentar={() => void consulta.refetch()}
      />
    );
  }
  return (
    <SeccionProgreso
      titulo="Progreso"
      nivel={progreso.alumno.nivel}
      estilos={progreso.estilos}
      evaluaciones={progreso.evaluaciones}
      recomendaciones={progreso.recomendaciones}
      sinEvaluaciones={TEXTO_SIN_EVALUACIONES}
      aviso={
        consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
          <Alerta>No pudimos actualizar el progreso. Lo que ves puede estar desactualizado.</Alerta>
        ) : null
      }
    />
  );
}
