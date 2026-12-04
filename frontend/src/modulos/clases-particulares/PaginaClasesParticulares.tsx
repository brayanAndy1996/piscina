import { type ClaseParticular, type Permiso, puede } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { ESTILO_BOTON } from '../../componentes/ui';
import { nombreDeLaPersona } from './etiquetas';
import { useUsuario } from '../sesion/contexto';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { ClasesPorCobrar } from './ClasesPorCobrar';
import { ClasesPorRegistrar } from './ClasesPorRegistrar';
import { DialogoCobrarClase } from './DialogoCobrarClase';
import { DialogoRegistrarAsistencia } from './DialogoRegistrarAsistencia';
import {
  DialogoAutorizarClase,
  DialogoCancelarClase,
  DialogoEditarClase,
  DialogoReprogramarClase,
} from './DialogosDeGestion';
import { FormularioClaseParticular } from './FormularioClaseParticular';
import { type AccionDeGestion, ListaDeClases } from './ListaDeClases';

type Pestana = 'todas' | 'nueva' | 'por-cobrar' | 'por-registrar';

/** Cada pestaña lleva el permiso que la habilita (DT-38): «Todas» y «Nueva clase», la gestión; «Por cobrar», el cobro; «Por registrar», la asistencia. */
const PESTANAS: readonly { valor: Pestana; texto: string; permiso: Permiso }[] = [
  { valor: 'todas', texto: 'Todas', permiso: 'AUTORIZAR_CLASES_PARTICULARES' },
  { valor: 'nueva', texto: 'Nueva clase', permiso: 'AUTORIZAR_CLASES_PARTICULARES' },
  { valor: 'por-cobrar', texto: 'Por cobrar', permiso: 'COBRAR_CLASE_PARTICULAR' },
  { valor: 'por-registrar', texto: 'Por registrar', permiso: 'REGISTRAR_ASISTENCIA' },
];

type Dialogo = { tipo: AccionDeGestion | 'cobrar' | 'registrar'; clase: ClaseParticular };

/**
 * `/panel/clases-particulares`: las clases particulares (HU-23 y HU-24, spec 016). El administrador ve «Todas» (la lista con filtros),
 * «Nueva clase», «Por cobrar» y «Por registrar»; la secretaria, «Por cobrar» y «Por registrar» (sección 2.1). La web no calcula ni decide nada:
 * la API decide el horario, el choque del entrenador, los estados, el monto y la ventana de la asistencia.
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
  const pestanas = PESTANAS.filter(({ permiso }) => puede(usuario.rol, permiso));
  const [pestana, setPestana] = useState<Pestana>(pestanas[0]?.valor ?? 'por-cobrar');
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
          className="grid grid-cols-2 gap-2 sm:max-w-2xl sm:grid-cols-4"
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

      {pestana === 'por-registrar' ? (
        <ClasesPorRegistrar
          alRegistrar={(clase) => {
            setAviso(null);
            setDialogo({ tipo: 'registrar', clase });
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
      {dialogo?.tipo === 'registrar' ? (
        <DialogoRegistrarAsistencia
          key={dialogo.clase.id}
          clase={dialogo.clase}
          alCerrar={cerrar}
          alTerminar={terminar}
        />
      ) : null}
    </div>
  );
}
