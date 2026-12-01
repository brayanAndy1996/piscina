import { type ClaseParticular, puede } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { ESTILO_BOTON } from '../../componentes/ui';
import { nombreDeLaPersona } from './etiquetas';
import { useUsuario } from '../sesion/contexto';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { ClasesPorCobrar } from './ClasesPorCobrar';
import { DialogoCobrarClase } from './DialogoCobrarClase';
import {
  DialogoAutorizarClase,
  DialogoCancelarClase,
  DialogoEditarClase,
  DialogoReprogramarClase,
} from './DialogosDeGestion';
import { FormularioClaseParticular } from './FormularioClaseParticular';
import { type AccionDeGestion, ListaDeClases } from './ListaDeClases';

type Pestana = 'todas' | 'nueva' | 'por-cobrar';

const PESTANAS: readonly { valor: Pestana; texto: string }[] = [
  { valor: 'todas', texto: 'Todas' },
  { valor: 'nueva', texto: 'Nueva clase' },
  { valor: 'por-cobrar', texto: 'Por cobrar' },
];

type Dialogo = { tipo: AccionDeGestion | 'cobrar'; clase: ClaseParticular };

/**
 * `/panel/clases-particulares`: las clases particulares (HU-23 y HU-24, spec 016a). El administrador ve «Todas» (la lista con filtros),
 * «Nueva clase» y «Por cobrar»; la secretaria, solo «Por cobrar» (sección 2.1). La web no calcula ni decide nada: la API decide el horario, el
 * choque del entrenador, los estados y el monto.
 */
export function PaginaClasesParticulares() {
  return (
    <RequierePermiso permiso="COBRAR_CLASE_PARTICULAR">
      <ContenidoClasesParticulares />
    </RequierePermiso>
  );
}

function ContenidoClasesParticulares() {
  const usuario = useUsuario();
  const gestiona = puede(usuario.rol, 'AUTORIZAR_CLASES_PARTICULARES');
  const pestanas = gestiona ? PESTANAS : PESTANAS.filter(({ valor }) => valor === 'por-cobrar');
  const [pestana, setPestana] = useState<Pestana>(gestiona ? 'todas' : 'por-cobrar');
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // Cada alta empieza con un formulario nuevo: otra clave de idempotencia y sin los datos de la anterior.
  const [altas, setAltas] = useState(0);

  const cerrar = () => setDialogo(null);
  const terminar = (_clase: ClaseParticular, mensaje: string) => {
    setAviso(mensaje);
    setDialogo(null);
  };

  return (
    <div className="space-y-4">
      <Link to="/panel" className="inline-block text-sky-800 underline">
        ← Volver al inicio
      </Link>
      <h1 className="text-2xl font-semibold text-slate-900">Clases particulares</h1>

      {pestanas.length > 1 ? (
        <div
          role="tablist"
          aria-label="Vistas de las clases particulares"
          className="grid grid-cols-1 gap-2 sm:max-w-xl sm:grid-cols-3"
        >
          {pestanas.map(({ valor, texto }) => (
            <button
              key={valor}
              type="button"
              role="tab"
              aria-selected={pestana === valor}
              onClick={() => {
                setAviso(null);
                setPestana(valor);
              }}
              className={pestana === valor ? ESTILO_BOTON.primario : ESTILO_BOTON.secundario}
            >
              {texto}
            </button>
          ))}
        </div>
      ) : null}

      {aviso ? (
        <p role="status" className="rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
          {aviso}
        </p>
      ) : null}

      {pestana === 'todas' && gestiona ? (
        <ListaDeClases
          alAccion={(tipo, clase) => {
            setAviso(null);
            setDialogo({ tipo, clase });
          }}
        />
      ) : null}
      {pestana === 'nueva' && gestiona ? (
        <section aria-label="Nueva clase particular" className="rounded-2xl bg-white p-4 ring-1 ring-sky-100 sm:p-6">
          <p className="mb-4 text-slate-700">
            Programa la clase de una persona con un entrenador. «Guardar» la deja creada, para revisarla después;
            «Guardar y autorizar» la deja lista para que recepción la cobre. Los precios ya incluyen IGV.
          </p>
          <FormularioClaseParticular
            key={altas}
            clase={null}
            alTerminar={(creada, autorizada) => {
              setAviso(
                `Clase de ${nombreDeLaPersona(creada)} guardada${autorizada ? ' y autorizada: ya aparece en «Por cobrar»' : ' como creada: autorízala en «Todas» cuando esté lista'}.`,
              );
              setAltas((n) => n + 1);
            }}
          />
        </section>
      ) : null}
      {pestana === 'por-cobrar' ? (
        <ClasesPorCobrar
          alCobrar={(clase) => {
            setAviso(null);
            setDialogo({ tipo: 'cobrar', clase });
          }}
        />
      ) : null}

      {dialogo?.tipo === 'editar' ? (
        <DialogoEditarClase key={dialogo.clase.id} clase={dialogo.clase} alCerrar={cerrar} alTerminar={terminar} />
      ) : null}
      {dialogo?.tipo === 'autorizar' ? (
        <DialogoAutorizarClase key={dialogo.clase.id} clase={dialogo.clase} alCerrar={cerrar} alTerminar={terminar} />
      ) : null}
      {dialogo?.tipo === 'reprogramar' ? (
        <DialogoReprogramarClase key={dialogo.clase.id} clase={dialogo.clase} alCerrar={cerrar} alTerminar={terminar} />
      ) : null}
      {dialogo?.tipo === 'cancelar' ? (
        <DialogoCancelarClase key={dialogo.clase.id} clase={dialogo.clase} alCerrar={cerrar} alTerminar={terminar} />
      ) : null}
      {dialogo?.tipo === 'cobrar' ? (
        <DialogoCobrarClase key={dialogo.clase.id} clase={dialogo.clase} alCerrar={cerrar} />
      ) : null}
    </div>
  );
}
