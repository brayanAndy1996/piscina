import {
  cambiarClasesExtraSchema,
  type ClaseDeLaOfertaDeRecuperacion,
  type CambiarClasesExtra,
  type RecuperacionAgendada,
} from '@aquagestion/contratos';
import { type FormEvent, useId, useRef, useState } from 'react';
import { ErrorDeApi, esErrorDeApi } from '../../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, Modal } from '../../../componentes/ui';
import { mensajeGeneral } from '../../../lib/errores';
import { formatearFechaCalendario } from '../../../lib/fechas';
import { nuevaClaveUuid } from '../../../lib/uuid';
import { diaYFechaCorta, recuperacionEnTexto } from '../../cierres/etiquetas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import { useCambiarClasesExtra, useOfertaDeClasesExtra } from './hooks';
import { clasesExtraEnTexto, esSinSalida, mensajeDeClasesExtra, porAsignarDelError } from './mensajes';
import { porSemanas, tituloDeSemana } from './semanas';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** Cuántas clases faltan programar, según la API. No se usa al cambiar una extra por otra (siempre es una). */
  porAsignar: number;
  /** La extra que se cambia por otra; sin ella, se asignan clases nuevas. */
  cambiando?: RecuperacionAgendada | undefined;
  alCerrar: () => void;
  alTerminar: (mensaje: string) => void;
}

interface Opcion {
  fecha: string;
  clase: ClaseDeLaOfertaDeRecuperacion;
}

const claveDe = (fecha: string, claseId: string) => `${fecha}|${claseId}`;

const lugaresEnTexto = (lugares: number) =>
  lugares === 0 ? 'Sin lugar' : lugares === 1 ? '1 lugar' : `${lugares} lugares`;

const capitalizar = (texto: string) => `${texto.charAt(0).toUpperCase()}${texto.slice(1)}`;

/**
 * «Asignar clases extra» (spec 045a, criterio 24) y «Cambiar» (criterio 10): las clases de la oferta, por semana y día, con sus lugares libres. Se eligen como mucho las que faltan programar (contador «5 de 7»)
 * y todo va en un solo envío. Las reglas las decide la API. Ante un rechazo se vuelven a pedir el mes y la oferta, y de lo elegido queda lo que siga libre. Un reintento tras un corte es el mismo envío, con las
 * mismas claves (criterio 21): no asigna dos veces.
 */
export function DialogoClasesExtra({ alumnoId, nombre, porAsignar, cambiando, alCerrar, alTerminar }: Propiedades) {
  const idGrupo = useId();
  const oferta = useOfertaDeClasesExtra(alumnoId);
  const cambiar = useCambiarClasesExtra(alumnoId);
  useAlPerderSesion(oferta.error, cambiar.error);
  const [seleccion, setSeleccion] = useState<readonly string[]>([]);
  const enCurso = useRef(false);
  /** El último envío: el mismo pedido reintentado usa las mismas claves. */
  const ultimo = useRef<{ firma: string; datos: CambiarClasesExtra } | null>(null);
  const pendiente = cambiar.isPending;
  const unaSola = cambiando !== undefined;

  const dias = oferta.data?.dias ?? [];
  const opciones = new Map<string, Opcion>(
    dias.flatMap(({ fecha, clases }) => clases.map((clase) => [claveDe(fecha, clase.id), { fecha, clase }] as const)),
  );
  // Solo cuenta lo que la oferta sigue ofreciendo con lugar.
  const elegidas = seleccion.filter((clave) => (opciones.get(clave)?.clase.cuposRestantes ?? 0) > 0);
  const limite = unaSola ? 1 : (porAsignarDelError(cambiar.error) ?? porAsignar);
  const deMas = !unaSola && elegidas.length > limite;
  const sinSalida = cambiar.isError && esSinSalida(cambiar.error);
  const reintentable =
    cambiar.isError &&
    !(cambiar.error instanceof ErrorDeApi && cambiar.error.estado < 500) &&
    !esErrorDeCambioDeSesion(cambiar.error);
  const errorALaVista = cambiar.isError && !esErrorDeApi(cambiar.error, 401) && !esErrorDeCambioDeSesion(cambiar.error);

  const alternar = (clave: string) => {
    // Con otra elección ya no es un reintento: se quita el aviso del corte. Si vuelve a elegir lo mismo, el envío conserva sus claves (`ultimo`).
    if (reintentable) cambiar.reset();
    if (unaSola) setSeleccion([clave]);
    else setSeleccion(elegidas.includes(clave) ? elegidas.filter((otra) => otra !== clave) : [...elegidas, clave]);
  };

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || elegidas.length === 0 || deMas) return;
    const quitar = cambiando ? [cambiando.id] : [];
    const ordenadas = [...elegidas].sort();
    const firma = JSON.stringify([ordenadas, quitar]);
    if (ultimo.current?.firma !== firma) {
      const asignar = ordenadas.flatMap((clave) => {
        const opcion = opciones.get(clave);
        return opcion ? [{ claseId: opcion.clase.id, fecha: opcion.fecha, claveIdempotencia: nuevaClaveUuid() }] : [];
      });
      ultimo.current = { firma, datos: cambiarClasesExtraSchema.parse({ asignar, quitar }) };
    }
    const { datos } = ultimo.current;
    enCurso.current = true;
    cambiar.mutate(datos, {
      onSuccess: () =>
        alTerminar(
          unaSola
            ? 'Se cambió la clase extra.'
            : datos.asignar.length === 1
              ? 'Se asignó 1 clase extra.'
              : `Se asignaron ${clasesExtraEnTexto(datos.asignar.length)}.`,
        ),
      onError: (error) => {
        // Las claves ya gastadas no sirven para otro envío.
        if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) ultimo.current = null;
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  const textoDelBoton = pendiente
    ? 'Guardando…'
    : reintentable
      ? 'Reintentar'
      : unaSola
        ? 'Cambiar clase'
        : elegidas.length === 1
          ? 'Asignar 1 clase'
          : elegidas.length > 1
            ? `Asignar ${elegidas.length} clases`
            : 'Asignar clases';

  return (
    <Modal
      titulo={unaSola ? 'Cambiar clase extra' : 'Asignar clases extra'}
      alCerrar={() => !pendiente && alCerrar()}
      ancho="amplio"
    >
      <form onSubmit={enviar} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong>.{' '}
          {cambiando ? (
            <>
              Cambias la clase extra del {recuperacionEnTexto(cambiando)}. Elige la nueva: la anterior se quita en el
              mismo paso y, si la nueva no se puede, se conserva.
            </>
          ) : (
            <>
              Elige las clases de este mes: solo se ofrecen las de su nivel, que aún no empiezan y a horas en que no
              tiene otra clase.
            </>
          )}
          {oferta.data ? ` Hasta el ${formatearFechaCalendario(oferta.data.hasta)}.` : null}
        </p>

        {oferta.isPending ? <Cargando texto="Cargando las clases disponibles…" /> : null}
        {oferta.isError && !esErrorDeApi(oferta.error, 401) ? (
          <div className="space-y-2">
            <Alerta>No pudimos cargar las clases disponibles. {mensajeGeneral(oferta.error)}</Alerta>
            <button type="button" onClick={() => void oferta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        ) : null}
        {oferta.data && dias.length === 0 ? (
          <p role="status" className="text-noche">
            No quedan clases que se le puedan asignar este mes.
          </p>
        ) : null}

        {dias.length > 0 ? (
          <fieldset disabled={pendiente || sinSalida} className="min-w-0">
            <legend className="sr-only">Clases disponibles</legend>
            {/* Se desplaza por dentro para que el contador y los botones queden siempre a la vista. */}
            <div className="max-h-[45dvh] space-y-4 overflow-y-auto rounded-control border border-separador p-3">
              {porSemanas(dias).map((semana) => (
                <div key={semana.lunes} className="space-y-3">
                  <h3 className="font-semibold text-noche">{tituloDeSemana(semana.lunes)}</h3>
                  {semana.dias.map(({ fecha, clases }) => (
                    <fieldset key={fecha} className="min-w-0">
                      <legend className="text-etiqueta font-semibold text-pizarra">
                        {capitalizar(diaYFechaCorta(fecha))}
                      </legend>
                      <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {clases.map((clase) => {
                          const clave = claveDe(fecha, clase.id);
                          const marcada = elegidas.includes(clave);
                          const horaTomada =
                            !unaSola &&
                            elegidas.some((otra) => {
                              const elegida = opciones.get(otra);
                              return (
                                otra !== clave &&
                                elegida?.fecha === fecha &&
                                elegida.clase.horaInicio === clase.horaInicio
                              );
                            });
                          const desactivada =
                            clase.cuposRestantes === 0 ||
                            horaTomada ||
                            (!unaSola && !marcada && elegidas.length >= limite);
                          return (
                            <label
                              key={clase.id}
                              className={`flex min-h-11 items-start gap-2 rounded-control border-2 border-separador p-2 has-[:checked]:border-aqua-profundo has-[:checked]:bg-destacada ${desactivada ? 'cursor-not-allowed bg-hundido text-texto-desactivado' : 'cursor-pointer bg-superficie text-noche'}`}
                            >
                              <input
                                type={unaSola ? 'radio' : 'checkbox'}
                                name={idGrupo}
                                checked={marcada}
                                disabled={desactivada}
                                onChange={() => alternar(clave)}
                                className="mt-0.5 size-5 shrink-0 accent-aqua-profundo focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
                              />
                              <span className="min-w-0">
                                <span className="block font-semibold tabular-nums">
                                  {clase.horaInicio} a {clase.horaFin}
                                </span>
                                <span className="block break-words text-etiqueta">
                                  {lugaresEnTexto(clase.cuposRestantes)} · {clase.entrenador.nombres}{' '}
                                  {clase.entrenador.apellidos}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
                </div>
              ))}
            </div>
          </fieldset>
        ) : null}

        {!unaSola && dias.length > 0 ? (
          <p role="status" className="font-semibold text-noche tabular-nums">
            {elegidas.length} de {limite} {limite === 1 ? 'clase elegida' : 'clases elegidas'}
          </p>
        ) : null}
        {errorALaVista ? <Alerta>{mensajeDeClasesExtra(cambiar.error, unaSola ? 'cambiar' : 'asignar')}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button
            type="submit"
            disabled={pendiente || sinSalida || elegidas.length === 0 || deMas}
            className={ESTILO_BOTON.primario}
          >
            {textoDelBoton}
          </button>
        </div>
      </form>
    </Modal>
  );
}
