import { puede } from '@aquagestion/contratos';
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { BotonDescargarPdf } from '../carnet/BotonDescargarPdf';
import { useCarnetDelAlumno } from '../carnet/hooks';
import { mensajeDeCarnet } from '../carnet/mensajes';
import { VistaCarnet } from '../carnet/VistaCarnet';
import { alcanceDe } from '../../lib/permisos';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { ComentariosParaRecepcion } from '../comentarios/ComentariosParaRecepcion';
import { ProgresoParaRecepcion } from '../evaluaciones/ProgresoParaRecepcion';
import { DialogoFoto } from '../foto/DialogoFoto';
import { SeccionFotos } from '../multimedia/SeccionFotos';
import { SeccionUsoDeImagen } from '../multimedia/SeccionUsoDeImagen';
import { veFotosDelAlumno } from '../multimedia/permisos';
import { SeccionMensualidad } from '../mensualidades/SeccionMensualidad';
import { SeccionClasesDelMes } from '../recuperables/extras/SeccionClasesDelMes';
import { SeccionRecuperables } from '../recuperables/SeccionRecuperables';
import { AsistenciaDelMes } from './AsistenciaDelMes';
import { DialogoRegenerarQr } from './DialogoRegenerarQr';
import { SeccionFicha } from './SeccionFicha';

/**
 * `/panel/alumnos/{id}`: el carnet de un alumno para el personal (HU-13, criterio 19 de 008), con «Descargar PDF» y, para quien puede cobrar
 * (`REGISTRAR_INSCRIPCION_Y_COBRO`), «Regenerar QR» y «Cambiar foto» o «Agregar foto» (archivo o cámara, criterio 28 de 008b), la sección «Mensualidad» con «Renovar» (010a, criterio 20) y la sección «Asistencia» del mes (009b, criterio 32), «Clases del mes» con las clases extra (045a, criterio 24; `AGENDAR_RECUPERACION`), «Clases recuperables» (018a, criterio 15; `AGENDAR_RECUPERACION`, con «Habilitar» y «Anular» solo para el administrador), la sección «Ficha» (012, criterio 26) y la sección «Progreso» (013, criterio 29), «Comentarios» con «Anular» (041a, criterio 33), «Uso de imagen» (014a, criterio 30; `REGISTRAR_INSCRIPCION_Y_COBRO`) y «Fotos» (014a, criterios 28 y 30; 041b: la secretaria las ve sin subir ni borrar). `ADMIN` y `SECRETARIA`.
 */
export function PaginaCarnetAlumno() {
  return (
    <RequierePermiso permiso="VER_CARNET" alcance="TODO">
      <ContenidoCarnetAlumno />
    </RequierePermiso>
  );
}

/** Los `id` de las secciones de la página, estables (spec 025a, criterio 20): el menú «Acciones» de la lista de alumnos enlaza a `#{id}`. */
export const ID_DE_SECCION = [
  'ficha',
  'progreso',
  'comentarios',
  'mensualidad',
  'clases-del-mes',
  'uso-de-imagen',
  'fotos',
  'clases-recuperables',
  'asistencia',
] as const;

/**
 * Marca una sección con su `id`. Es un contenedor en la página y no un atributo de cada componente: `SeccionProgreso` y `CargaDelProgreso` también los usa el
 * panel del alumno, y varias secciones cambian de `section` mientras cargan; así el `id` está siempre, también mientras cargan o fallan.
 */
function ConId({ id, children }: { id: (typeof ID_DE_SECCION)[number]; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-4">
      {children}
    </div>
  );
}

/** Cuánto tiempo, como mucho, se vuelve a alinear la sección con el `#` mientras la página termina de dibujarse. */
const MS_PARA_ALINEAR = 4000;

/**
 * Con un `#` que es una sección (`/panel/alumnos/{id}#ficha`), lleva la vista a esa sección y enfoca su título (spec 025a, criterio 20; DT-14), cuando
 * la sección ya se dibujó. Las secciones piden sus datos aparte y la página crece mientras llegan: se vuelve a alinear en cada cambio de tamaño, hasta que
 * la persona toca, desplaza o usa el teclado (entonces ya se movió y no se la vuelve a llevar) o pasan unos segundos.
 */
function useIrALaSeccionDelHash(listo: boolean, hash: string) {
  useEffect(() => {
    const id = hash.startsWith('#') ? hash.slice(1) : '';
    if (!listo || !ID_DE_SECCION.some((valida) => valida === id)) return;
    let enfocada = false;
    let quieta = true;
    const alinear = (): boolean => {
      const seccion = document.getElementById(id);
      const titulo = seccion?.querySelector<HTMLElement>('h2');
      if (!seccion || !titulo) return false;
      if (quieta) {
        seccion.scrollIntoView?.({ block: 'start' });
        if (!enfocada) {
          titulo.setAttribute('tabindex', '-1');
          titulo.focus({ preventScroll: true });
          enfocada = true;
        }
      }
      return true;
    };
    const mover = () => {
      quieta = false;
    };
    const eventos = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    for (const evento of eventos) window.addEventListener(evento, mover, { passive: true });
    const intento = alinear();
    const cambio = new MutationObserver(() => {
      if (!enfocada) alinear();
    });
    const tamano = typeof ResizeObserver === 'function' ? new ResizeObserver(() => void alinear()) : null;
    const raiz = document.getElementById(id)?.parentElement ?? document.body;
    if (!intento) cambio.observe(raiz, { childList: true, subtree: true });
    tamano?.observe(raiz);
    const fin = window.setTimeout(() => {
      cambio.disconnect();
      tamano?.disconnect();
    }, MS_PARA_ALINEAR);
    return () => {
      for (const evento of eventos) window.removeEventListener(evento, mover);
      window.clearTimeout(fin);
      cambio.disconnect();
      tamano?.disconnect();
    };
  }, [listo, hash]);
}

function ContenidoCarnetAlumno() {
  const { id = '' } = useParams();
  const usuario = useUsuario();
  const consulta = useCarnetDelAlumno(id);
  useAlPerderSesion(consulta.error);
  const ubicacion = useLocation();
  const navegar = useNavigate();
  useIrALaSeccionDelHash(consulta.data !== undefined, ubicacion.hash);
  const origen = ubicacion.state as { desdeLista?: unknown; desdeAuditoria?: unknown } | null;
  // Desde «Auditoría» se puede llegar a quien nunca pagó: no es alumno y no tiene ficha.
  const sinFichaDesdeAuditoria = origen?.desdeAuditoria === true && esErrorDeApi(consulta.error, 404);
  const vieneDeDondeSeVuelve = origen?.desdeLista === true || sinFichaDesdeAuditoria;
  // Desde la lista (o la auditoría), «volver» retrocede en el historial: así vuelve con los filtros y la página que tenía.
  const volverAtras = (evento: MouseEvent<HTMLAnchorElement>) => {
    if (
      !vieneDeDondeSeVuelve ||
      evento.button !== 0 ||
      evento.metaKey ||
      evento.ctrlKey ||
      evento.shiftKey ||
      evento.altKey
    )
      return;
    evento.preventDefault();
    void navegar(-1);
  };
  const [dialogo, setDialogo] = useState(false);
  const [dialogoFoto, setDialogoFoto] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  const carnet = consulta.data;
  const puedeRegenerar = puede(usuario.rol, 'REGISTRAR_INSCRIPCION_Y_COBRO');
  // La asistencia del mes es de `VER_REPORTES_ASISTENCIA` con alcance `TODO` (009b, criterio 31): el entrenador y el alumno no la ven.
  const veAsistencia = alcanceDe(usuario.rol, 'VER_REPORTES_ASISTENCIA') === 'TODO';
  // La ficha con los datos médicos y del apoderado es de `VER_FICHA_ALUMNO` con alcance `TODO` (012, criterio 26; DR-6).
  const veFicha = alcanceDe(usuario.rol, 'VER_FICHA_ALUMNO') === 'TODO';
  // «Fotos» es de `VER_MULTIMEDIA` (administrador y secretaria: todas; la secretaria sin subir ni borrar) y «Uso de imagen» de `REGISTRAR_INSCRIPCION_Y_COBRO` (014a, criterios 28 y 30).
  const veFotos = veFotosDelAlumno(usuario.rol);
  // «Clases del mes» (045a, criterio 24) y «Clases recuperables» son de `AGENDAR_RECUPERACION` (administrador y secretaria); «Pasar clases de <mes>» y «Anular» solo de `HABILITAR_CLASES_RECUPERABLES` (018a, criterio 15; 045b, criterio 33).
  const veRecuperables = puede(usuario.rol, 'AGENDAR_RECUPERACION');

  return (
    <div className="flex flex-col gap-4">
      <Link
        to={sinFichaDesdeAuditoria ? '/panel/auditoria' : '/panel/alumnos'}
        onClick={volverAtras}
        className={ESTILO_ENLACE}
      >
        {sinFichaDesdeAuditoria ? '← Volver a Auditoría' : '← Volver a la lista de alumnos'}
      </Link>
      <h1 className="titulo-pagina">Carnet del alumno</h1>

      {hecho ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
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
          {veFicha ? (
            <ConId id="ficha">
              <SeccionFicha alumnoId={carnet.alumno.id} />
            </ConId>
          ) : null}
          {veFicha ? (
            <ConId id="progreso">
              <ProgresoParaRecepcion alumnoId={carnet.alumno.id} />
            </ConId>
          ) : null}
          {veFicha ? (
            <ConId id="comentarios">
              <ComentariosParaRecepcion alumnoId={carnet.alumno.id} />
            </ConId>
          ) : null}
          {puedeRegenerar ? (
            <ConId id="uso-de-imagen">
              <SeccionUsoDeImagen
                alumnoId={carnet.alumno.id}
                nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
              />
            </ConId>
          ) : null}
          {veFotos ? (
            <ConId id="fotos">
              <SeccionFotos alumnoId={carnet.alumno.id} />
            </ConId>
          ) : null}
          {puedeRegenerar ? (
            <ConId id="mensualidad">
              <SeccionMensualidad alumnoId={carnet.alumno.id} />
            </ConId>
          ) : null}
          {veRecuperables ? (
            <ConId id="clases-del-mes">
              <SeccionClasesDelMes
                alumnoId={carnet.alumno.id}
                nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
              />
            </ConId>
          ) : null}
          {veRecuperables ? (
            <ConId id="clases-recuperables">
              <SeccionRecuperables
                alumnoId={carnet.alumno.id}
                nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
                puedeHabilitar={puede(usuario.rol, 'HABILITAR_CLASES_RECUPERABLES')}
              />
            </ConId>
          ) : null}
          {veAsistencia ? (
            <ConId id="asistencia">
              <AsistenciaDelMes
                alumnoId={carnet.alumno.id}
                nombre={`${carnet.alumno.nombres} ${carnet.alumno.apellidos}`}
                puedeRegistrar={puede(usuario.rol, 'REGISTRAR_ASISTENCIA')}
              />
            </ConId>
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
            <Alerta>
              {sinFichaDesdeAuditoria
                ? 'Esta persona todavía no es alumno: no tiene ficha.'
                : mensajeDeCarnet(consulta.error)}
            </Alerta>
            {esErrorDeApi(consulta.error, 404) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <Cargando texto="Cargando el carnet…" />
      )}
    </div>
  );
}
