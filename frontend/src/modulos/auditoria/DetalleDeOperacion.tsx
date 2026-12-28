import type { DatoDeAuditoria, DetalleDeAuditoria, FilaDeAuditoria } from '@aquagestion/contratos';
import type { UseQueryResult } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Modal } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaHora } from '../../lib/fechas';
import { DatosAnteriores } from './DatosAnteriores';
import { textoDelAlumno, textoDeQuien } from './formato';
import { TablaDeCambios } from './TablaDeCambios';

interface Propiedades {
  /** La fila que se tocó: su nombre es el título mientras llega el detalle. */
  fila: FilaDeAuditoria;
  detalle: UseQueryResult<DetalleDeAuditoria>;
  alCerrar: () => void;
  /** Un 401 o un 403 al pedir los datos anteriores: la pantalla no debe dejar nada a la vista. */
  alPerderAcceso: (error: unknown) => void;
}

/** El detalle de una operación (spec 036, criterios 11 a 16 y 19 c y d), en una ventana sobre la lista: al cerrarla todo sigue como estaba. */
export function DetalleDeOperacion({ fila, detalle, alCerrar, alPerderAcceso }: Propiedades) {
  const noExiste = esErrorDeApi(detalle.error, 404);
  return (
    <Modal titulo={fila.operacion} alCerrar={alCerrar} ancho="amplio">
      <div className="mt-3 flex flex-col gap-4 [overflow-wrap:anywhere]">
        {/* Primero y arriba: el foco entra aquí. La franja se queda pegada arriba de la ventana, así sigue a la vista aunque el detalle sea largo. */}
        <div className="sticky -top-5 z-10 -mx-5 -my-2 flex justify-end bg-superficie px-5 py-2 sm:-top-6 sm:-mx-6 sm:px-6">
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
        </div>
        {detalle.data ? (
          <Contenido detalle={detalle.data} alPerderAcceso={alPerderAcceso} />
        ) : detalle.isError && !detalle.isFetching ? (
          <div className="space-y-3">
            <Alerta>
              {noExiste
                ? 'No encontramos esta operación.'
                : `No se pudo cargar el detalle. ${mensajeGeneral(detalle.error)}`}
            </Alerta>
            {noExiste ? null : (
              <button type="button" onClick={() => void detalle.refetch()} className={ESTILO_BOTON.secundario}>
                Reintentar
              </button>
            )}
          </div>
        ) : (
          <Cargando texto="Cargando el detalle…" />
        )}
      </div>
    </Modal>
  );
}

function Contenido({
  detalle,
  alPerderAcceso,
}: {
  detalle: DetalleDeAuditoria;
  alPerderAcceso: (error: unknown) => void;
}) {
  // Los que tienen un «antes» se comparan en columnas; los demás son un solo valor.
  const cambios = detalle.datos.filter((dato) => dato.antes !== undefined);
  const sueltos = detalle.datos.filter((dato) => dato.antes === undefined);
  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-2">
        <Renglon nombre="Fecha y hora">{formatearFechaHora(detalle.fechaHora)}</Renglon>
        <Renglon nombre="Quién">{textoDeQuien(detalle.quien)}</Renglon>
        <Renglon nombre="Tipo">{detalle.tipo}</Renglon>
        {detalle.sobre === null ? null : <Renglon nombre="Sobre qué">{detalle.sobre}</Renglon>}
        {detalle.alumno === null ? null : (
          <Renglon nombre="Alumno">
            <span className="block">{textoDelAlumno(detalle.alumno)}</span>
            {/* Quien no llegó a ser alumno no tiene ficha: la marca hace que esa página lo diga y ofrezca volver aquí. */}
            <Link
              to={`/panel/alumnos/${encodeURIComponent(detalle.alumno.id)}`}
              state={{ desdeAuditoria: true }}
              className={ESTILO_ENLACE}
            >
              Ver la ficha
            </Link>
          </Renglon>
        )}
        {detalle.ip === null ? null : <Renglon nombre="Dirección IP">{detalle.ip}</Renglon>}
      </dl>
      {cambios.length > 0 ? <Cambios datos={cambios} /> : null}
      {sueltos.length > 0 ? <Sueltos datos={sueltos} /> : null}
      {detalle.motivo === null ? null : detalle.motivo.visible ? (
        <p className="whitespace-pre-wrap text-noche">
          <span className="font-semibold">Motivo: </span>
          {detalle.motivo.texto}
        </p>
      ) : (
        <p className="text-pizarra">Se guardó un motivo, pero aquí no se muestra</p>
      )}
      {detalle.hayOtrosDatos ? <Aviso>Hay otros datos guardados que no se muestran</Aviso> : null}
      {detalle.tieneDatosAnteriores ? (
        <DatosAnteriores key={detalle.id} id={detalle.id} alPerderAcceso={alPerderAcceso} />
      ) : null}
    </>
  );
}

function Renglon({ nombre, children }: { nombre: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-etiqueta font-semibold text-pizarra">{nombre}</dt>
      <dd className="text-noche">{children}</dd>
    </div>
  );
}

function Cambios({ datos }: { datos: readonly DatoDeAuditoria[] }) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="space-y-2">
      <h3 id={idTitulo} className="titulo-seccion">
        Qué cambió
      </h3>
      <TablaDeCambios idTitulo={idTitulo} datos={datos} />
    </section>
  );
}

function Sueltos({ datos }: { datos: readonly DatoDeAuditoria[] }) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="space-y-2">
      <h3 id={idTitulo} className="titulo-seccion">
        Datos
      </h3>
      <dl className="grid gap-3 sm:grid-cols-2">
        {datos.map((dato, indice) => (
          <Renglon key={indice} nombre={dato.dato}>
            {dato.despues}
          </Renglon>
        ))}
      </dl>
    </section>
  );
}
