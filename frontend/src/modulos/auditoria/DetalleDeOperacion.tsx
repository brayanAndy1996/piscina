import type { DatoDeAuditoria, DetalleDeAuditoria, FilaDeAuditoria } from '@aquagestion/contratos';
import type { UseQueryResult } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Modal } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaHora } from '../../lib/fechas';
import { textoDelAlumno, textoDeQuien } from './formato';

interface Propiedades {
  /** La fila que se tocó: su nombre es el título mientras llega el detalle. */
  fila: FilaDeAuditoria;
  detalle: UseQueryResult<DetalleDeAuditoria>;
  alCerrar: () => void;
}

/** El detalle de una operación (spec 036, criterios 11 a 16 y 19 c y d), en una ventana sobre la lista: al cerrarla todo sigue como estaba. */
export function DetalleDeOperacion({ fila, detalle, alCerrar }: Propiedades) {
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
          <Contenido detalle={detalle.data} />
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

function Contenido({ detalle }: { detalle: DetalleDeAuditoria }) {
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

/** «Antes» y «Después» en columnas; en el celular, uno debajo del otro, cada uno con su rótulo. */
function Cambios({ datos }: { datos: readonly DatoDeAuditoria[] }) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="space-y-2">
      <h3 id={idTitulo} className="titulo-seccion">
        Qué cambió
      </h3>
      <table aria-labelledby={idTitulo} className="w-full table-fixed border-collapse text-left max-sm:block">
        <thead className="max-sm:sr-only">
          <tr className="border-b border-separador text-etiqueta text-pizarra">
            <th scope="col" className="py-2 pr-3 font-semibold">
              Dato
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Antes
            </th>
            <th scope="col" className="py-2 font-semibold">
              Después
            </th>
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {datos.map((dato, indice) => (
            <tr key={indice} className="border-b border-separador align-top last:border-b-0 max-sm:block max-sm:py-2">
              <th scope="row" className="py-2 pr-3 font-semibold text-noche max-sm:block max-sm:py-0">
                {dato.dato}
              </th>
              <td className="py-2 pr-3 text-noche max-sm:block max-sm:py-0.5">
                <span className="text-pizarra sm:hidden">Antes: </span>
                {dato.antes}
              </td>
              <td className="py-2 text-noche max-sm:block max-sm:py-0.5">
                <span className="text-pizarra sm:hidden">Después: </span>
                {dato.despues}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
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
