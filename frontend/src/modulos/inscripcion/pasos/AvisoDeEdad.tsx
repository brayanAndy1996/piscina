import { useEffect, useRef } from 'react';
import { Alerta, ESTILO_BOTON } from '../../../componentes/ui';

interface Propiedades {
  /** Lo que dice la fecha de nacimiento, contrario a lo respondido al inicio. */
  caso: 'ES_MAYOR' | 'ES_MENOR';
  /** Cambia en cada intento de avanzar: el aviso vuelve a acercarse a la vista. */
  intento: number;
  alCorregirFecha: () => void;
  alInscribirComoMayor: () => void;
  alAgregarApoderado: () => void;
}

/** La fecha de nacimiento no cuadra con «¿A quién inscribes?» (038c, criterio 46): no se avanza hasta resolverlo. */
export function AvisoDeEdad({ caso, intento, alCorregirFecha, alInscribirComoMayor, alAgregarApoderado }: Propiedades) {
  // En el celular, el aviso y sus botones quedarían debajo de la barra pegada de «Atrás» y «Siguiente»: se llevan al centro de la pantalla.
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    aviso.current?.scrollIntoView?.({ block: 'center' });
  }, [intento]);
  return (
    <div ref={aviso} className="space-y-2">
      <Alerta>
        {caso === 'ES_MAYOR'
          ? 'Según la fecha de nacimiento, es mayor de edad.'
          : 'Según la fecha de nacimiento, es menor de edad: se inscribe con su apoderado.'}
      </Alerta>
      <div className="flex flex-wrap gap-2">
        {caso === 'ES_MAYOR' ? (
          <>
            <button type="button" onClick={alCorregirFecha} className={ESTILO_BOTON.secundario}>
              Corregir la fecha
            </button>
            <button type="button" onClick={alInscribirComoMayor} className={ESTILO_BOTON.secundario}>
              Inscribir como mayor de edad
            </button>
          </>
        ) : (
          <button type="button" onClick={alAgregarApoderado} className={ESTILO_BOTON.secundario}>
            Agregar al apoderado
          </button>
        )}
      </div>
    </div>
  );
}
