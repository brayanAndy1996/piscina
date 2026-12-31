import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { ESTILO_BOTON } from '../../componentes/ui';
import { alcanceDe } from '../../lib/permisos';
import { AvisoDeCuenta } from '../cuenta/AvisoDeCuenta';
import { IndicadoresDeLaAcademia } from '../dashboard/IndicadoresDeLaAcademia';
import { ConsumoDeAlumnos } from '../limite-alumnos/ConsumoDeAlumnos';
import { PanelDelAlumno } from '../panel-alumno/PanelDelAlumno';
import { InicioDelEntrenador } from '../panel-entrenador/InicioDelEntrenador';
import { MiQr } from '../panel-entrenador/MiQr';
import { FechaDeHoy, InicioDeRecepcion, veInicioDeRecepcion } from './InicioDeRecepcion';
import { useUsuario } from '../sesion/contexto';
import { ETIQUETA_ROL } from '../sesion/etiquetas';
import { RUTA_CAMBIAR_CLAVE } from '../sesion/hooks';

/**
 * `/panel`: el inicio con los datos de la cuenta. La navegación es el menú del marco (`MenuPrincipal`, DR-13); el alumno ve además su
 * panel de consulta, el entrenador su QR (035a) y sus clases de hoy (021c), el administrador los indicadores de la academia (032), y quien puede abrir la caja, verificar pagos o cobrar inscripciones ve el resumen de recepción (021b).
 *
 * Importa la matriz directamente de `@aquagestion/contratos`: la prueba protegida del criterio 65 b de la 005b
 * (`scripts/test/vite-no-sirve-enlaces-ronda2-005b.test.mjs`) pide este módulo para comprobar cómo Vite sirve los contratos.
 */
export function PaginaPanel() {
  const usuario = useUsuario();
  const conResumen = veInicioDeRecepcion(usuario.rol);
  // Los indicadores de la academia son solo del alcance `TODO` (hoy, el administrador): para los demás roles ni se monta ni se pide (032, criterio 17).
  const verIndicadores = alcanceDe(usuario.rol, 'VER_REPORTES_FINANCIEROS') === 'TODO';

  const veMiPanel = MATRIZ_PERMISOS.VER_CARNET[usuario.rol] === 'PROPIO';

  return (
    <div className="space-y-6">
      {/* El aviso de la cuenta del alumno va arriba de todo el inicio (043a, criterio 20 a). */}
      {veMiPanel ? <AvisoDeCuenta /> : null}

      <section className="seccion destacada animate-entrar p-5 sm:p-7">
        <p className="text-sm text-pizarra">Tu panel</p>
        <h1 className="titulo-pagina mt-1 break-words">
          {usuario.nombres} {usuario.apellidos}
        </h1>
        {conResumen ? <FechaDeHoy /> : null}
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-noche">
          <dt className="text-etiqueta font-semibold text-pizarra">Rol</dt>
          <dd>{ETIQUETA_ROL[usuario.rol]}</dd>
          <dt className="text-etiqueta font-semibold text-pizarra">Academia</dt>
          <dd className="break-words">{usuario.academia.nombre}</dd>
        </dl>
        <div className="mt-5">
          <Link to={RUTA_CAMBIAR_CLAVE} className={ESTILO_BOTON.secundario}>
            Cambiar contraseña
          </Link>
        </div>
      </section>

      {/* El consumo del límite, antes de las cifras (049, criterio 20); el componente no se muestra a quien no inscribe ni cobra. */}
      <ConsumoDeAlumnos />

      {verIndicadores ? <IndicadoresDeLaAcademia /> : null}

      {conResumen ? <InicioDeRecepcion /> : null}

      {MATRIZ_PERMISOS.VER_FICHA_ALUMNO[usuario.rol] === 'DATOS_LIMITADOS' ? (
        <>
          {/* Su QR, para mostrarlo en recepción (spec 035a): va primero porque se busca al llegar. */}
          <MiQr />
          <InicioDelEntrenador />
        </>
      ) : null}

      {veMiPanel ? <PanelDelAlumno /> : null}
    </div>
  );
}
