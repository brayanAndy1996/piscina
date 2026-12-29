/** «Antes» y «Después» en columnas; en el celular, uno debajo del otro, cada uno con su rótulo. `idTitulo` es el del título que la nombra. */
export function TablaDeCambios({
  idTitulo,
  datos,
}: {
  idTitulo: string;
  datos: readonly { dato: string; antes?: string | undefined; despues: string }[];
}) {
  return (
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
  );
}
