import { puede } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso } from '../../componentes/ui';
import { CargaDelProgreso } from '../evaluaciones/CargaDelProgreso';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { DialogoBorrarFoto } from './DialogoBorrarFoto';
import { type FotoDeGaleria, GaleriaPorMes } from './GaleriaPorMes';
import { useFotosDelAlumno } from './hooks';
import {
  mensajeDeLasFotos,
  textoDeSubidasDelMes,
  textoSinConsentimiento,
  TEXTO_FOTO_BORRADA,
  TEXTO_FOTO_YA_NO_ESTABA,
  TEXTO_NO_SE_PUDO_BORRAR_AJENA,
  TEXTO_SIN_FOTOS_DEL_ALUMNO,
} from './mensajes';
import { puedeBorrarFoto, subeConAprobacion, subeFotos } from './permisos';
import { SubirFotos } from './SubirFotos';
import { VisorDeFoto } from './VisorDeFoto';

const ESTILO_SECCION = 'space-y-4 seccion p-4 sm:p-6';

/**
 * La sección «Fotos» de un alumno (spec 014a, criterios 28 y 30; 041b, criterio 48; HU-22, RN-19): las fotos que la sesión ve agrupadas por mes, con quién
 * subió cada una; las pendientes dicen «Pendiente» y las suyas rechazadas, el motivo. El administrador y el entrenador tienen «Subir fotos» con «N de 20
 * este mes» (las del entrenador quedan pendientes, y se avisa) y «Borrar» con confirmación donde les toca; la secretaria solo mira. La API vuelve a
 * comprobar todo con la sesión. Sin autorización de uso de imagen no hay botón de subir. El mes sale de la API (`mesEnCurso`), nunca del reloj del
 * navegador. Un error de las fotos no afecta al resto de la página.
 */
export function SeccionFotos({ alumnoId }: { alumnoId: string }) {
  const id = useId();
  const usuario = useUsuario();
  const consulta = useFotosDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  const [abierta, setAbierta] = useState<FotoDeGaleria | null>(null);
  const [porBorrar, setPorBorrar] = useState<FotoDeGaleria | null>(null);
  // Lo que pasó con el último borrado; `fallo` si no se pudo, que no se muestra como un éxito.
  const [hecho, setHecho] = useState<{ texto: string; fallo: boolean } | null>(null);
  const datos = consulta.data;
  const rol = usuario.rol;
  const puedeSubir = subeFotos(rol);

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
      {hecho?.fallo ? <Aviso>{hecho.texto}</Aviso> : null}
      {hecho && !hecho.fallo ? (
        <p role="status" className="rounded-control border border-exito/30 bg-exito-fondo p-3 text-exito">
          {hecho.texto}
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
              quedaPendiente={subeConAprobacion(rol)}
            />
          )}
        </div>
      ) : null}

      {multimedia.length === 0 ? (
        <p className="text-noche">{TEXTO_SIN_FOTOS_DEL_ALUMNO}</p>
      ) : (
        <GaleriaPorMes
          fotos={multimedia}
          origen="personal"
          mostrarAutor
          alAbrir={setAbierta}
          {...(puedeSubir
            ? {
                alBorrar: (foto: FotoDeGaleria) => {
                  setHecho(null);
                  setPorBorrar(foto);
                },
                puedeBorrar: (foto: FotoDeGaleria) => puedeBorrarFoto(usuario, foto),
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
            if (!yaNoEstaba) setHecho({ texto: TEXTO_FOTO_BORRADA, fallo: false });
            else if (subeConAprobacion(rol)) setHecho({ texto: TEXTO_NO_SE_PUDO_BORRAR_AJENA, fallo: true });
            else setHecho({ texto: TEXTO_FOTO_YA_NO_ESTABA, fallo: false });
          }}
        />
      ) : null}
    </section>
  );
}
