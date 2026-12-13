import { buscarSolicitudesSchema } from '@aquagestion/contratos';
import { type FormEvent, useState } from 'react';
import { CampoTexto, ESTILO_BOTON } from '../../componentes/ui';

/**
 * «Buscar por código, DNI o nombre» sobre la lista de solicitudes (023b, criterio 34, D-35). Busca al enviar (Enter o «Buscar»), con el mismo
 * esquema que la API (`buscarSolicitudesSchema`: de 2 a 60 caracteres, sin caracteres de control); un texto vacío equivale a quitar la
 * búsqueda. «Quitar búsqueda» aparece solo mientras hay una búsqueda aplicada. El filtro de estado sigue valiendo.
 */
export function BuscadorDeSolicitudes({
  buscar,
  alBuscar,
}: {
  /** La búsqueda aplicada (vacía si no hay). */
  buscar: string;
  alBuscar: (texto: string) => void;
}) {
  const [texto, setTexto] = useState(buscar);
  const [error, setError] = useState<string | null>(null);

  const alEnviar = (evento: FormEvent) => {
    evento.preventDefault();
    const validado = buscarSolicitudesSchema.safeParse(texto);
    if (!validado.success) {
      setError(validado.error.issues[0]?.message ?? 'Revisa lo que escribiste.');
      return;
    }
    setError(null);
    setTexto(validado.data ?? '');
    alBuscar(validado.data ?? '');
  };

  const quitar = () => {
    setTexto('');
    setError(null);
    alBuscar('');
  };

  return (
    <form role="search" onSubmit={alEnviar} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <div className="sm:w-full sm:max-w-md">
        <CampoTexto
          etiqueta="Buscar por código, DNI o nombre"
          autoComplete="off"
          enterKeyHint="search"
          value={texto}
          error={error ?? undefined}
          onChange={(evento) => {
            setTexto(evento.target.value);
            setError(null);
          }}
        />
      </div>
      <div className="flex flex-col gap-2 sm:mt-[1.625rem] sm:flex-row">
        <button type="submit" className={ESTILO_BOTON.primario}>
          Buscar
        </button>
        {buscar ? (
          <button type="button" onClick={quitar} className={ESTILO_BOTON.secundario}>
            Quitar búsqueda
          </button>
        ) : null}
      </div>
    </form>
  );
}
