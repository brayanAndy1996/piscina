import { CampoSelect } from './ui';

interface Propiedades {
  /** Cuántos meses seguidos se pueden elegir desde el mes elegido (de 1 a 12). */
  maximo: number;
  valor: number;
  alElegir: (meses: number) => void;
  error?: string | undefined;
}

/** «¿Cuántos meses?» (039, criterio 49): un pago es de 1 a 12 meses seguidos. */
export function CampoCantidadDeMeses({ maximo, valor, alElegir, error }: Propiedades) {
  return (
    <CampoSelect
      etiqueta="¿Cuántos meses?"
      value={String(valor)}
      error={error}
      onChange={(evento) => alElegir(Number(evento.target.value))}
    >
      {Array.from({ length: maximo }, (_, indice) => indice + 1).map((cantidad) => (
        <option key={cantidad} value={cantidad}>
          {cantidad === 1 ? '1 mes' : `${cantidad} meses`}
        </option>
      ))}
    </CampoSelect>
  );
}
