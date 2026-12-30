/**
 * El pie de las páginas de una academia con logo propio (046, criterio 5.2): como el encabezado lleva el logo de la academia, «Mybra Tech»
 * se dice también al final de la página. No se imprime.
 */
export function PieMybraTech({ className = '' }: { className?: string }) {
  return <footer className={`text-center text-etiqueta text-pizarra print:hidden ${className}`}>Mybra Tech</footer>;
}
