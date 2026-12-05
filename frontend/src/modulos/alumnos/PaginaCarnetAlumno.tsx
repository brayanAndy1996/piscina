import { puede } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { BotonDescargarPdf } from '../carnet/BotonDescargarPdf';
import { useCarnetDelAlumno } from '../carnet/hooks';
import { mensajeDeCarnet } from '../carnet/mensajes';
import { VistaCarnet } from '../carnet/VistaCarnet';
import { alcanceDe } from '../../lib/permisos';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { ProgresoParaRecepcion } from '../evaluaciones/ProgresoParaRecepcion';
import { DialogoFoto } from '../foto/DialogoFoto';
import { SeccionFotos } from '../multimedia/SeccionFotos';
import { SeccionUsoDeImagen } from '../multimedia/SeccionUsoDeImagen';
import { veFotosDelAlumno } from '../multimedia/permisos';
import { SeccionMensualidad } from '../mensualidades/SeccionMensualidad';
import { SeccionRecuperables } from '../recuperables/SeccionRecuperables';
import { AsistenciaDelMes } from './AsistenciaDelMes';
import { DialogoRegenerarQr } from './DialogoRegenerarQr';
import { SeccionFicha } from './SeccionFicha';

/**
 * `/panel/alumnos/{id}`: el carnet de un alumno para el personal (HU-13, criterio 19 de 008), con «Descargar PDF» y, para quien puede cobrar
 * (`REGISTRAR_INSCRIPCION_Y_COBRO`), «Regenerar QR» y «Cambiar foto» o «Agregar foto» (archivo o cámara, criterio 28 de 008b), la sección «Mensualidad» con «Renovar» (010a, criterio 20) y la sección «Asistencia» del mes (009b, criterio 32), «Clases recuperables» (018a, criterio 15; `AGENDAR_RECUPERACION`, con «Habilitar» y «Anular» solo para el administrador), la sección «Ficha» (012, criterio 26) y la sección «Progreso» (013, criterio 29), «Uso de imagen» (014a, criterio 30; `REGISTRAR_INSCRIPCION_Y_COBRO`) y, para el administrador, «Fotos» (014a, criterios 28 y 30). `ADMIN` y `SECRETARIA`.
 */
export function PaginaCarnetAlumno() {
  return (
    <RequierePermiso permiso="VER_CARNET" alcance="TODO">
      <ContenidoCarnetAlumno />
    </RequierePermiso>
  );
}

function ContenidoCarnetAlumno() {
  const { id = '' } = useParams();
  const usuario = useUsuario();
  const consulta = useCarnetDelAlumno(id);
  useAlPerderSesion(consulta.error);
  const [dialogo, setDialogo] = useState(false);
  const [dialogoFoto, setDialogoFoto] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  const carnet = consulta.data;
  const puedeRegenerar = puede(usuario.rol, 'REGISTRAR_INSCRIPCION_Y_COBRO');
  // La asistencia del mes es de `VER_REPORTES_ASISTENCIA` con alcance `TODO` (009b, criterio 31): el entrenador y el alumno no la ven.
  const veAsistencia = alcanceDe(usuario.rol, 'VER_REPORTES_ASISTENCIA') === 'TODO';
  // La ficha con los datos médicos y del apoderado es de `VER_FICHA_ALUMNO` con alcance `TODO` (012, criterio 26; DR-6).
  const veFicha = alcanceDe(usuario.rol, 'VER_FICHA_ALUMNO') === 'TODO';
  // «Fotos» es de `VER_MULTIMEDIA` (administrador: todas; la secretaria no) y «Uso de imagen» de `REGISTRAR_INSCRIPCION_Y_COBRO` (014a, criterios 28 y 30).
  const veFotos = veFotosDelAlumno(usuario.rol);
  // «Clases recuperables» es de `AGENDAR_RECUPERACION` (administrador y secretaria); «Habilitar» y «Anular» solo de `HABILITAR_CLASES_RECUPERABLES` (018a, criterio 15).
  const veRecuperables = puede(usuario.rol, 'AGENDAR_RECUPERACION');

  return (
    <div className="space-y-4">
      <Link to="/panel/alumnos" className="inline-block text-sky-800 underline">
        ← Volver a la búsqueda
      </Link>
      <h1 className="text-2xl font-semibold text-slate-900">Carnet del alumno</h1>

      {hecho ? (
        <p role="status" className="rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
          {hecho}
        </p>
      ) : null}

      {carnet ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar el carnet. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <VistaCarnet
            carnet={carnet}
            acciones={
              <>
                <BotonDescargarPdf alumnoId={carnet.alumno.id} />
                {puedeRegenerar ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setHecho(null);
                        setDialogoFoto(true);
                      }}
                      className={ESTILO_BOTON.secundario}
                    >
                      {carnet.foto ? 'Cambiar foto' : 'Agregar foto'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHecho(null);
                        setDialogo(true);
                      }}
                      className={ESTILO_BOTON.secundario}
                    >
                      Regenerar QR
                    </button>
                  </>
                ) : null}
              </>
            }
          />
          {veFicha ? <SeccionFicha alumnoId={carnet.alumno.id} /> : null}
          {veFicha ? <ProgresoParaRecepcion alumnoId={carnet.alumno.id} /> : null}
          {puedeRegenerar ? (
            <SeccionUsoDeImagen
              alumnoId={carnet.alumno.id}
              nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
            />
          ) : null}
          {veFotos ? <SeccionFotos alumnoId={carnet.alumno.id} /> : null}
          {puedeRegenerar ? <SeccionMensualidad alumnoId={carnet.alumno.id} /> : null}
          {veRecuperables ? (
            <SeccionRecuperables
              alumnoId={carnet.alumno.id}
              nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
              puedeHabilitar={puede(usuario.rol, 'HABILITAR_CLASES_RECUPERABLES')}
            />
          ) : null}
          {veAsistencia ? (
            <AsistenciaDelMes
              alumnoId={carnet.alumno.id}
              nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
              puedeRegistrar={puede(usuario.rol, 'REGISTRAR_ASISTENCIA')}
            />
          ) : null}
          {dialogoFoto ? (
            <DialogoFoto
              titulo={carnet.foto ? 'Cambiar foto' : 'Agregar foto'}
              destino={{ tipo: 'alumno', id: carnet.alumno.id }}
              nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
              alCerrar={() => setDialogoFoto(false)}
              alGuardar={() => {
                setDialogoFoto(false);
                setHecho('Se guardó la foto del alumno.');
              }}
            />
          ) : null}
          {dialogo ? (
            <DialogoRegenerarQr
              alumnoId={carnet.alumno.id}
              nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
              alCerrar={() => setDialogo(false)}
              alRegenerar={() => {
                setDialogo(false);
                setHecho(
                  'Se generó un QR nuevo. El anterior ya no sirve: imprime el carnet nuevo y entrégaselo al alumno.',
                );
              }}
            />
          ) : null}
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDeCarnet(consulta.error)}</Alerta>
            {esErrorDeApi(consulta.error, 404) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <p role="status" className="text-slate-700">
          Cargando el carnet…
        </p>
      )}
    </div>
  );
}
