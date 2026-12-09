import { buscarPersonasParaClaseSchema, type PersonaParaClase } from '@aquagestion/contratos';
import { useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoTexto, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useBuscarPersonas } from './hooks';

const ETIQUETA_ESTADO_PERSONA: Readonly<Record<PersonaParaClase['estado'], string>> = {
  CLIENTE: 'Cliente',
  ALUMNO_ACTIVO: 'Alumno',
  ALUMNO_VENCIDO: 'Alumno vencido',
};

interface Propiedades {
  alElegir: (persona: PersonaParaClase) => void;
}

/**
 * Busca a la persona de la clase por DNI o nombre (criterio 7 de 016, DR-1): alumnos y clientes, nunca a quien está dado de baja. El texto va en
 * el cuerpo de un `POST` y no queda en la dirección de la página ni en la de la API. Quien lo usa recibe a la persona elegida con `alElegir`.
 */
export function BuscadorDePersona({ alElegir }: Propiedades) {
  const [texto, setTexto] = useState('');
  const [errorDeTexto, setErrorDeTexto] = useState<string | null>(null);
  const busqueda = useBuscarPersonas();
  useAlPerderSesion(busqueda.error);
  const buscando = busqueda.isPending;
  const resultado = busqueda.data;

  const buscar = () => {
    if (buscando) return;
    const validado = buscarPersonasParaClaseSchema.safeParse({ texto });
    if (!validado.success) {
      setErrorDeTexto(validado.error.issues[0]?.message ?? 'Escribe el DNI o el nombre.');
      return;
    }
    setErrorDeTexto(null);
    busqueda.mutate(validado.data, {
      onError: (falla) => {
        const deCampo = erroresPorCampo(falla).find(({ campo }) => campo === 'texto');
        if (deCampo) setErrorDeTexto(deCampo.mensaje);
      },
    });
  };

  const errorGeneral =
    busqueda.isError &&
    !esErrorDeApi(busqueda.error, 401) &&
    !esErrorDeCambioDeSesion(busqueda.error) &&
    erroresPorCampo(busqueda.error).length === 0;

  return (
    <div className="flex flex-col gap-3">
      <div role="search" className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="sm:flex-1">
          <CampoTexto
            etiqueta="Buscar a la persona por DNI o nombre"
            autoComplete="off"
            ayuda="Escribe al menos 3 letras o los 8 dígitos del DNI. Una persona nueva se registra primero con el formulario de inscripción."
            value={texto}
            error={errorDeTexto ?? undefined}
            onChange={(evento) => {
              setTexto(evento.target.value);
              setErrorDeTexto(null);
            }}
            onKeyDown={(evento) => {
              // Enter busca, no guarda la clase: el campo vive dentro del formulario de la clase.
              if (evento.key === 'Enter') {
                evento.preventDefault();
                buscar();
              }
            }}
          />
        </div>
        <button type="button" onClick={buscar} disabled={buscando} className={`${ESTILO_BOTON.secundario} sm:mt-6`}>
          {buscando ? 'Buscando…' : 'Buscar'}
        </button>
      </div>

      {errorGeneral ? <Alerta>{mensajeGeneral(busqueda.error)}</Alerta> : null}

      {resultado ? (
        resultado.personas.length === 0 ? (
          <p role="status" className="tarjeta p-4 text-center text-pizarra">
            No encontramos personas con ese DNI o nombre.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <ul aria-label="Personas encontradas" className="flex flex-col gap-2">
              {resultado.personas.map((persona) => (
                <li
                  key={persona.id}
                  className="tarjeta flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                >
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-noche">
                      {persona.nombres} {persona.apellidos}
                    </p>
                    <p className="flex flex-wrap items-center gap-2 text-sm tabular-nums text-pizarra">
                      DNI {persona.dni}
                      <Insignia color={persona.estado === 'CLIENTE' ? 'gris' : 'azul'}>
                        {ETIQUETA_ESTADO_PERSONA[persona.estado]}
                      </Insignia>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => alElegir(persona)}
                    aria-label={`Elegir a ${persona.nombres} ${persona.apellidos}`}
                    className={ESTILO_BOTON.primario}
                  >
                    Elegir
                  </button>
                </li>
              ))}
            </ul>
            {resultado.hayMas ? (
              <p
                role="status"
                className="rounded-control border border-informacion/30 bg-informacion-fondo p-3 text-informacion"
              >
                Hay más resultados; escribe más letras.
              </p>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}
