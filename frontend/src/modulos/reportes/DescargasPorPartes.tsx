import { type ArchivoDeInscripciones, TOPE_DE_INSCRIPCIONES_POR_ARCHIVO } from '@aquagestion/contratos';
import { useId } from 'react';
import { ESTILO_BOTON } from '../../componentes/ui';
import { rangoEnPalabras } from './formato';
import { type useDescargarReporte } from './hooks';

export const AVISO_DE_DATOS_PERSONALES =
  'Contiene datos personales y fotos, también de menores de edad. No lo compartas.';
export const MENSAJE_DIA_QUE_NO_CABE = `Son más de ${TOPE_DE_INSCRIPCIONES_POR_ARCHIVO} en un día: no caben en un archivo.`;

/**
 * Desactivado sin quitarlo del teclado: armar el archivo puede tardar y un botón `disabled` pierde el foco. El segundo clic lo ignora `useDescargarReporte`, que
 * permite una descarga a la vez.
 */
export const ESTILO_DESCARGA = `${ESTILO_BOTON.secundario} max-sm:w-full aria-disabled:cursor-not-allowed aria-disabled:bg-desactivado aria-disabled:text-texto-desactivado aria-disabled:shadow-none aria-disabled:active:scale-100`;

/**
 * Las descargas de «Inscripciones en línea» (spec 044, criterios 12 y 16): el archivo lleva dos imágenes por fila, así que el rango va en las partes que calculó la
 * API. Con una, «Descargar Excel»; con varias, un botón por parte. Una parte que no cabe (un solo día con demasiadas) sale sin botón y con su explicación.
 */
export function DescargasPorPartes({
  archivos,
  descarga,
}: {
  archivos: readonly ArchivoDeInscripciones[];
  descarga: ReturnType<typeof useDescargarReporte>;
}) {
  const idTitulo = useId();
  const idAviso = useId();
  const variasPartes = archivos.length > 1;
  const ocupada = descarga.isPending || descarga.cerrandoLaSesion;
  const enPreparacion =
    descarga.isPending && descarga.pedido?.reporte === 'INSCRIPCIONES_EN_LINEA' ? descarga.pedido.consulta : null;

  return (
    <section aria-labelledby={idTitulo} className="tarjeta space-y-3 p-4 sm:p-5">
      <h3 id={idTitulo} className="titulo-tarjeta">
        Descargar en Excel
      </h3>
      <p id={idAviso} className="text-sm font-semibold text-atencion">
        {AVISO_DE_DATOS_PERSONALES}
      </p>
      {variasPartes ? (
        <p className="text-sm text-pizarra">
          Cada archivo admite hasta {TOPE_DE_INSCRIPCIONES_POR_ARCHIVO} inscripciones: el periodo va en{' '}
          {archivos.length} partes, que se descargan de una en una.
        </p>
      ) : null}
      <ul className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {archivos.map((archivo) => {
          const rango = `Del ${rangoEnPalabras(archivo.desde, archivo.hasta)} (${archivo.cantidad})`;
          if (archivo.cantidad > TOPE_DE_INSCRIPCIONES_POR_ARCHIVO) {
            return (
              <li key={archivo.desde} className="text-sm text-noche sm:basis-full">
                <span className="font-semibold tabular-nums">{rango}.</span> {MENSAJE_DIA_QUE_NO_CABE}
              </li>
            );
          }
          const preparando = enPreparacion?.['desde'] === archivo.desde && enPreparacion['hasta'] === archivo.hasta;
          return (
            <li key={archivo.desde}>
              <button
                type="button"
                aria-disabled={ocupada}
                aria-describedby={`${idTitulo} ${idAviso}`}
                onClick={() => {
                  if (ocupada) return;
                  descarga.descargar(
                    { reporte: 'INSCRIPCIONES_EN_LINEA', consulta: { desde: archivo.desde, hasta: archivo.hasta } },
                    'xlsx',
                  );
                }}
                className={`${ESTILO_DESCARGA} tabular-nums`}
              >
                {preparando ? 'Preparando el archivo…' : variasPartes ? rango : 'Descargar Excel'}
              </button>
            </li>
          );
        })}
      </ul>
      {/* La región está siempre en la página para que el lector de pantalla anuncie lo que aparece en ella; vacía, no suma espacio. */}
      <p role="status" className="text-sm text-pizarra empty:-mt-3">
        {descarga.isPending
          ? enPreparacion
            ? `Preparando el archivo del ${rangoEnPalabras(enPreparacion['desde'] ?? '', enPreparacion['hasta'] ?? '')}. Puede tardar unos segundos; no cierres la página.`
            : 'Todavía se está preparando otra descarga.'
          : ''}
      </p>
    </section>
  );
}
