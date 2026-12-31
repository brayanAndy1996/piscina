/**
 * La franja con el color de los encabezados en el borde superior del panel y de las páginas públicas de una academia (spec 048a,
 * criterio 14). Es decorativa: sin texto, sin rol y oculta a los lectores de pantalla. No se imprime.
 */
export function FranjaDeAcademia() {
  return (
    <div aria-hidden="true" data-franja-de-academia="" className="h-2 w-full shrink-0 bg-encabezado print:hidden" />
  );
}
