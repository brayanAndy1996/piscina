import { Alerta, ESTILO_BOTON } from '../../../componentes/ui';

interface Propiedades {
  /** Lo que dice la fecha de nacimiento, contrario a lo respondido al inicio. */
  caso: 'ES_MAYOR' | 'ES_MENOR';
  alCorregirFecha: () => void;
  alInscribirComoMayor: () => void;
  alAgregarApoderado: () => void;
}

/** La fecha de nacimiento no cuadra con «¿A quién inscribes?» (038c, criterio 46): no se avanza hasta resolverlo. */
export function AvisoDeEdad({ caso, alCorregirFecha, alInscribirComoMayor, alAgregarApoderado }: Propiedades) {
  return (
    <div className="space-y-2">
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
