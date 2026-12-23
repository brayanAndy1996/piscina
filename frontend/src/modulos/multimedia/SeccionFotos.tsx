import { type Multimedia, puede } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso } from '../../componentes/ui';
import { CargaDelProgreso } from '../evaluaciones/CargaDelProgreso';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { DialogoBorrarFoto } from './DialogoBorrarFoto';
import { GaleriaPorMes } from './GaleriaPorMes';
import { useFotosDelAlumno } from './hooks';
import {
  mensajeDeLasFotos,
  textoDeSubidasDelMes,
  textoSinConsentimiento,
  TEXTO_SIN_FOTOS_DEL_ALUMNO,
  TEXTO_SIN_FOTOS_PROPIAS,
} from './mensajes';
import { subeFotos, veFotosDeTodos } from './permisos';
import { SubirFotos } from './SubirFotos';
import { VisorDeFoto } from './VisorDeFoto';

const ESTILO_SECCION = 'space-y-4 seccion p-4 sm:p-6';

/**
 * La sección «Fotos» de un alumno (spec 014a, criterio 28 y, para el administrador, 30; HU-22, RN-19): las fotos que la sesión ve agrupadas por mes
 * (las del entrenador, solo las que subió él; las del administrador, todas, con el nombre de quien las subió), «Subir fotos» con «N de 20 este mes»
 * y «Borrar» con confirmación en cada una. La subida y el borrado se muestran según la matriz de permisos (`SUBIR_MULTIMEDIA`); la API vuelve a
 * comprobarlo con la sesión. Sin autorización de uso de imagen no hay botón de subir. El mes sale de la API (`mesEnCurso`), nunca del reloj del
 * navegador. Un error de las fotos no afecta al resto de la página; para el entrenador, un 404 (el alumno no es de sus clases) no muestra la sección.
 */
export function SeccionFotos({ alumnoId }: { alumnoId: string }) {
  const id = useId();
  const usuario = useUsuario();
  const consulta = useFotosDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  const [abierta, setAbierta] = useState<Multimedia | null>(null);
  const [porBorrar, setPorBorrar] = useState<Multimedia | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const datos = consulta.data;
  const rol = usuario.rol;
  const puedeSubir = subeFotos(rol);
  const delTodos = veFotosDeTodos(rol);

  // El entrenador abre la ficha de cualquier alumno, pero las fotos siguen siendo de los de sus clases (041a, criterio 32): con un 404 la sección no se muestra.
  if (rol === 'ENTRENADOR' && esErrorDeApi(consulta.error, 404)) return null;

  if (!datos) {
    return (
      <CargaDelProgreso
        titulo="Fotos"
        cargando="las fotos"
        error={consulta.error}
        mensaje={mensajeDeLasFotos}
        reintentar={() => void consulta.refetch()}
      />
    );
  }

  const { alumno, subidasDelMes, multimedia } = datos;
  const nombreCompleto = `${alumno.nombres} ${alumno.apellidos}`;
  const restantes = Math.max(subidasDelMes.maximo - subidasDelMes.usadas, 0);
  const puedeRegistrar = puede(rol, 'REGISTRAR_INSCRIPCION_Y_COBRO');

  return (
    <section aria-labelledby={id} className={ESTILO_SECCION}>
      <h2 id={id} className="titulo-seccion">
        Fotos
      </h2>
      {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
        <Alerta>No pudimos actualizar las fotos. Lo que ves puede estar desactualizado.</Alerta>
      ) : null}
      {hecho ? (
        <p role="status" className="rounded-control border border-exito/30 bg-exito-fondo p-3 text-exito">
          {hecho}
        </p>
      ) : null}

      {puedeSubir ? (
        <div className="space-y-3">
          <p className="font-medium text-noche">{textoDeSubidasDelMes(subidasDelMes.usadas, subidasDelMes.maximo)}</p>
          {!datos.consentimientoImagen ? (
            <Aviso>{textoSinConsentimiento(alumno.nombres, puedeRegistrar)}</Aviso>
          ) : restantes === 0 ? (
            <Aviso>
              {alumno.nombres} ya tiene las {subidasDelMes.maximo} fotos de este mes. Borra alguna para subir otra.
            </Aviso>
          ) : (
            <SubirFotos
              alumnoId={alumno.id}
              nombre={alumno.nombres}
              restantes={restantes}
              puedeRegistrar={puedeRegistrar}
            />
          )}
        </div>
      ) : null}

      {multimedia.length === 0 ? (
        <p className="text-noche">{delTodos ? TEXTO_SIN_FOTOS_DEL_ALUMNO : TEXTO_SIN_FOTOS_PROPIAS}</p>
      ) : (
        <GaleriaPorMes
          fotos={multimedia}
          origen="personal"
          mostrarAutor={delTodos}
          alAbrir={setAbierta}
          {...(puedeSubir
            ? {
                alBorrar: (foto: Multimedia) => {
                  setHecho(null);
                  setPorBorrar(foto);
                },
              }
            : {})}
        />
      )}

      {abierta ? <VisorDeFoto foto={abierta} origen="personal" alCerrar={() => setAbierta(null)} /> : null}
      {porBorrar ? (
        <DialogoBorrarFoto
          foto={porBorrar}
          nombre={nombreCompleto}
          alCerrar={() => setPorBorrar(null)}
          alBorrar={(yaNoEstaba) => {
            setPorBorrar(null);
            setHecho(yaNoEstaba ? 'Esa foto ya no estaba. Actualizamos la lista.' : 'Se borró la foto.');
          }}
        />
      ) : null}
    </section>
  );
}
