import type { ConsentimientoImagen } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, ESTILO_BOTON, Insignia, Modal } from '../../componentes/ui';
import { formatearFecha } from '../../lib/fechas';
import { useUsuario } from '../sesion/contexto';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useConsentimientoImagen, useFotosDelAlumno, useRegistrarConsentimientoImagen } from './hooks';
import { mensajeDeConsentimiento, mensajeDeLaConsulta } from './mensajes';
import { veFotosDeTodos } from './permisos';

const ESTILO_SECCION = 'space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100 sm:p-6';

type Vigente = ConsentimientoImagen['vigente'];

/** De dónde viene y cuándo se registró, en una línea: «Marcado en la inscripción el 30/11/2026, por su apoderado». */
function detalleDelVigente(vigente: NonNullable<Vigente>): string {
  const donde = vigente.origen === 'INSCRIPCION' ? 'Marcado en la inscripción' : 'Registrado en recepción';
  const quien = vigente.otorgadoPor === 'APODERADO' ? 'por su apoderado' : 'por el propio alumno';
  return `${donde} el ${formatearFecha(vigente.registradoEn)}, ${quien}`;
}

/** Lo que avisa la revocación antes de confirmarla (DR-6). Sin saber cuántas fotos hay (recepción no las ve), lo dice sin el número. */
export function avisoDeRevocacion(nombre: string, fotos: number | null): string {
  if (fotos === null) return `Se borrarán todas las fotos de ${nombre}. No se puede deshacer.`;
  if (fotos === 0) return `${nombre} todavía no tiene fotos. Se retirará la autorización.`;
  if (fotos === 1) return `Se borrará la foto de ${nombre}. No se puede deshacer.`;
  return `Se borrarán las ${fotos} fotos de ${nombre}. No se puede deshacer.`;
}

interface PropiedadesDialogo {
  alumnoId: string;
  nombre: string;
  /** `true` registra la autorización; `false`, la revocación. */
  aceptado: boolean;
  esMenor: boolean;
  /** Cuántas fotos se borrarían, o `null` si quien registra no las puede ver. */
  fotos: number | null;
  alCerrar: () => void;
  alRegistrar: () => void;
}

function DialogoUsoDeImagen({ alumnoId, nombre, aceptado, esMenor, fotos, alCerrar, alRegistrar }: PropiedadesDialogo) {
  const registrar = useRegistrarConsentimientoImagen();
  useAlPerderSesion(registrar.error);
  const pendiente = registrar.isPending;
  const errorGeneral =
    registrar.isError && !esErrorDeApi(registrar.error, 401) && !esErrorDeCambioDeSesion(registrar.error);
  const sinSalida = registrar.isError && (esErrorDeApi(registrar.error, 404) || esErrorDeApi(registrar.error, 403));

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };
  const confirmar = () => {
    if (pendiente || sinSalida) return;
    registrar.mutate({ alumnoId, aceptado }, { onSuccess: alRegistrar });
  };

  return (
    <Modal titulo={aceptado ? 'Registrar autorización' : 'Registrar revocación'} alCerrar={cerrar}>
      <div className="mt-2 space-y-4">
        <p className="text-slate-700">
          Alumno: <strong className="break-words text-slate-900">{nombre}</strong>
        </p>
        {aceptado ? (
          <p className="text-slate-800">
            Confirma que {esMenor ? `el apoderado de ${nombre}` : nombre} firmó en recepción la autorización de uso de
            imagen. Desde ahora el entrenador puede subir sus fotos.
          </p>
        ) : (
          <p role="note" className="rounded-lg bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200">
            {avisoDeRevocacion(nombre, fotos)}
          </p>
        )}
        {errorGeneral ? <Alerta>{mensajeDeConsentimiento(registrar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button
            type="button"
            onClick={confirmar}
            disabled={pendiente || sinSalida}
            className={aceptado ? ESTILO_BOTON.primario : ESTILO_BOTON.peligro}
          >
            {pendiente ? 'Guardando…' : aceptado ? 'Registrar autorización' : 'Registrar revocación'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * La sección «Uso de imagen» de `/panel/alumnos/{id}` para quien tiene `REGISTRAR_INSCRIPCION_Y_COBRO` (administrador y secretaria; spec 014a, criterio 30;
 * D-07, DR-5, DR-6, RNF-05): dice si el uso de imagen está autorizado, de dónde viene y cuándo se registró, y ofrece «Registrar autorización» o «Registrar
 * revocación». Revocar borra todas las fotos del alumno: antes avisa cuántas son (si quien registra las puede ver, es decir, el administrador) y que no se
 * puede deshacer. Lo que el alumno ve o no ve lo decide la API.
 */
export function SeccionUsoDeImagen({ alumnoId, nombre }: { alumnoId: string; nombre: string }) {
  const id = useId();
  const usuario = useUsuario();
  const consulta = useConsentimientoImagen(alumnoId);
  useAlPerderSesion(consulta.error);
  // Cuántas fotos se borrarían solo lo sabe quien las ve todas (el administrador); la secretaria no las puede pedir.
  const cuentaFotos = veFotosDeTodos(usuario.rol);
  const fotos = useFotosDelAlumno(alumnoId, cuentaFotos);
  const [dialogo, setDialogo] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  const datos = consulta.data;

  if (!datos) {
    if (consulta.isError && esErrorDeApi(consulta.error, 401)) return null;
    return (
      <section aria-labelledby={id} className={ESTILO_SECCION}>
        <h2 id={id} className="text-xl font-semibold text-slate-900">
          Uso de imagen
        </h2>
        {consulta.isError ? (
          <>
            <Alerta>{mensajeDeLaConsulta(consulta.error)}</Alerta>
            {esErrorDeApi(consulta.error, 404) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </>
        ) : (
          <p role="status" className="text-slate-700">
            Cargando el uso de imagen…
          </p>
        )}
      </section>
    );
  }

  const { vigente, esMenor } = datos;
  const autorizado = vigente?.aceptado === true;
  const cantidad = cuentaFotos && fotos.data ? fotos.data.multimedia.length : null;

  return (
    <section aria-labelledby={id} className={ESTILO_SECCION}>
      <h2 id={id} className="text-xl font-semibold text-slate-900">
        Uso de imagen
      </h2>
      {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
        <Alerta>No pudimos actualizar el uso de imagen. Lo que ves puede estar desactualizado.</Alerta>
      ) : null}
      {hecho ? (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900 ring-1 ring-emerald-200">
          {hecho}
        </p>
      ) : null}
      <p className="flex flex-wrap items-center gap-2 text-lg font-medium text-slate-900">
        <span>Uso de imagen: {autorizado ? 'autorizado' : 'no autorizado'}</span>
        <Insignia color={autorizado ? 'verde' : 'gris'}>{autorizado ? 'Autorizado' : 'Sin autorización'}</Insignia>
      </p>
      <p className="break-words text-slate-800">
        {vigente === null
          ? 'Todavía no se registró nada.'
          : vigente.aceptado
            ? detalleDelVigente(vigente)
            : `Revocado: ${detalleDelVigente(vigente)}`}
      </p>
      {esMenor ? (
        <p className="text-sm text-slate-700">Es menor de edad: la autorización la firma su apoderado en recepción.</p>
      ) : null}
      {autorizado ? null : <Aviso>Sin autorización, el entrenador no puede subir fotos de {nombre}.</Aviso>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => {
            setHecho(null);
            setDialogo(true);
          }}
          className={autorizado ? ESTILO_BOTON.secundario : ESTILO_BOTON.primario}
        >
          {autorizado ? 'Registrar revocación' : 'Registrar autorización'}
        </button>
      </div>
      {dialogo ? (
        <DialogoUsoDeImagen
          alumnoId={alumnoId}
          nombre={nombre}
          aceptado={!autorizado}
          esMenor={esMenor}
          fotos={cantidad}
          alCerrar={() => setDialogo(false)}
          alRegistrar={() => {
            setDialogo(false);
            setHecho(
              autorizado
                ? `Se registró la revocación del uso de imagen de ${nombre}.${cantidad === 0 ? '' : ' Sus fotos se borraron.'}`
                : `Se registró la autorización de uso de imagen de ${nombre}.`,
            );
          }}
        />
      ) : null}
    </section>
  );
}
