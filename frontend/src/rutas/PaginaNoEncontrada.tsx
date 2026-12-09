import { Link } from 'react-router';
import { TarjetaCentrada } from '../componentes/TarjetaCentrada';
import { ESTILO_BOTON } from '../componentes/ui';

export function PaginaNoEncontrada() {
  return (
    <TarjetaCentrada>
      <h1 className="titulo-pagina text-center">Página no encontrada</h1>
      <p className="mt-2 text-center text-pizarra">La dirección que abriste no existe.</p>
      <div className="mt-6 flex justify-center">
        <Link to="/" className={ESTILO_BOTON.primario}>
          Volver al inicio
        </Link>
      </div>
    </TarjetaCentrada>
  );
}
