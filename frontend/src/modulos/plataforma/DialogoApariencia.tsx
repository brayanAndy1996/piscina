import {
  type AcademiaResumen,
  COLOR_POR_DEFECTO,
  colorDeBotonesLegible,
  colorDeEncabezadosLegible,
  colorSchema,
  FORMAS_DE_FONDO,
  MENSAJE_COLOR_NO_SE_LEE,
  type RespuestaApariencia,
  tonoLegibleMasCercano,
} from '@aquagestion/contratos';
import { type ChangeEvent, type CSSProperties, type FormEvent, useEffect, useRef, useState } from 'react';
import simboloMybraTech from '../../assets/mybratech-simbolo.png';
import { CuadroDeLogo } from '../../componentes/Distintivo';
import { Alerta, CampoTexto, Cargando, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { variablesDeApariencia } from '../../lib/apariencia';
import { useApariencia, useGuardarColores, useRedirigirSiNoAutenticado } from './hooks';
import { mensajeDeApariencia } from './mensajes';
import { SeccionFondo } from './SeccionFondo';

interface Propiedades {
  academia: AcademiaResumen;
  alCerrar: () => void;
}

/**
 * «Apariencia» de una academia (spec 048, criterios 18 y 39): los colores de los botones y de los encabezados, con vista previa, y las imágenes
 * de fondo para escritorio y celular. Los elige solo el Superadmin (D-44.6). La vista previa fija los colores en su propio recuadro: la
 * pantalla de la plataforma no cambia.
 */
export function DialogoApariencia({ academia, alCerrar }: Propiedades) {
  const consulta = useApariencia(academia.id);
  useRedirigirSiNoAutenticado(consulta.error);
  const cerrar = (
    <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
      Cerrar
    </button>
  );

  return (
    <Modal titulo={`Apariencia de ${academia.nombre}`} alCerrar={alCerrar} ancho="amplio">
      {consulta.data ? (
        <>
          <FormularioDeColores academia={academia} guardados={consulta.data} />
          <div className="mt-6 border-t border-borde-suave pt-4">
            <p className="text-sm text-pizarra">
              Las imágenes de fondo se ven en el ingreso, la inscripción y el seguimiento. Se guardan una por una,
              aparte de los colores.
            </p>
            <div className="mt-3 grid gap-6 sm:grid-cols-2 sm:items-start">
              {FORMAS_DE_FONDO.map((forma) => (
                <SeccionFondo key={forma} academia={academia} forma={forma} fondos={consulta.data.fondos} />
              ))}
            </div>
          </div>
          <div className="mt-6 flex flex-col sm:flex-row sm:justify-end">{cerrar}</div>
        </>
      ) : consulta.isError ? (
        <div className="mt-4 space-y-3">
          <Alerta>No se pudo cargar la apariencia. {mensajeDeApariencia(consulta.error)}</Alerta>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {cerrar}
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.primario}>
              Reintentar
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <Cargando texto="Cargando la apariencia…" textoVisible />
          <div className="flex justify-end">{cerrar}</div>
        </div>
      )}
    </Modal>
  );
}

/** Lo que hay en un campo: lo escrito y el último color bien escrito (`null` es «por defecto»), que es el que muestra la vista previa. */
interface Eleccion {
  texto: string;
  color: string | null;
}

const desde = (color: string | null): Eleccion => ({ texto: color ?? '', color });

function escrita(texto: string, anterior: Eleccion): Eleccion {
  if (texto.trim() === '') return { texto, color: null };
  const leido = colorSchema.safeParse(texto.trim());
  return { texto, color: leido.success ? leido.data : anterior.color };
}

const tieneFormato = (texto: string) => texto.trim() === '' || colorSchema.safeParse(texto.trim()).success;

/** Lo que se está escribiendo (`#` y menos de seis dígitos) no es todavía un error: se avisa al salir del campo. */
const aMedioEscribir = (texto: string) => /^#?[0-9a-f]{0,5}$/i.test(texto.trim());

function FormularioDeColores({
  academia,
  guardados,
}: Pick<Propiedades, 'academia'> & { guardados: RespuestaApariencia }) {
  const guardar = useGuardarColores(academia.id);
  useRedirigirSiNoAutenticado(guardar.error);
  const [botones, setBotones] = useState(() => desde(guardados.colorBotones));
  const [encabezados, setEncabezados] = useState(() => desde(guardados.colorEncabezados));
  const primero = useRef<HTMLInputElement>(null);
  // La ventana se abrió cargando: al llegar los datos, el foco pasa al primer control.
  useEffect(() => primero.current?.focus(), []);

  const sirve = (eleccion: Eleccion, legible: (color: string) => boolean) =>
    tieneFormato(eleccion.texto) && (eleccion.color === null || legible(eleccion.color));
  const sePuedeGuardar = sirve(botones, colorDeBotonesLegible) && sirve(encabezados, colorDeEncabezadosLegible);

  const cambiar = (fijar: (eleccion: Eleccion) => void) => (eleccion: Eleccion) => {
    // Lo que se dijo del guardado anterior ya no vale para lo que se está eligiendo.
    if (!guardar.isPending) guardar.reset();
    fijar(eleccion);
  };

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (!sePuedeGuardar || guardar.isPending) return;
    guardar.mutate({ colorBotones: botones.color, colorEncabezados: encabezados.color });
  }

  return (
    <form onSubmit={enviar} noValidate className="mt-4 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 sm:items-start">
        <div className="space-y-4">
          <CampoColor
            titulo="Color de los botones"
            de="de los botones"
            para="Botones, enlaces, opción activa del menú y anillo de foco."
            porDefecto={COLOR_POR_DEFECTO.botones}
            legible={colorDeBotonesLegible}
            eleccion={botones}
            guardando={guardar.isPending}
            alCambiar={cambiar(setBotones)}
            referencia={primero}
          />
          <CampoColor
            titulo="Color de los encabezados"
            de="de los encabezados"
            para="La franja de arriba y el encabezado del carnet."
            porDefecto={COLOR_POR_DEFECTO.encabezados}
            legible={colorDeEncabezadosLegible}
            eleccion={encabezados}
            guardando={guardar.isPending}
            alCambiar={cambiar(setEncabezados)}
          />
        </div>
        <VistaPrevia
          nombre={academia.nombre}
          botones={botones.color ?? COLOR_POR_DEFECTO.botones}
          encabezados={encabezados.color ?? COLOR_POR_DEFECTO.encabezados}
        />
      </div>

      {guardar.isError ? (
        <Alerta>No se pudieron guardar los colores. {mensajeDeApariencia(guardar.error)}</Alerta>
      ) : null}
      <p role="status" className="text-cuerpo font-semibold text-exito">
        {guardar.isSuccess ? 'Colores guardados.' : null}
      </p>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <button
          type="button"
          onClick={() => {
            cambiar(setBotones)(desde(null));
            setEncabezados(desde(null));
          }}
          disabled={guardar.isPending}
          className={ESTILO_BOTON.secundario}
        >
          Restablecer
        </button>
        <button type="submit" disabled={!sePuedeGuardar || guardar.isPending} className={ESTILO_BOTON.primario}>
          {guardar.isPending ? 'Guardando…' : 'Guardar colores'}
        </button>
      </div>
    </form>
  );
}

interface PropiedadesCampoColor {
  titulo: string;
  /** «de los botones» o «de los encabezados», para los nombres de los controles. */
  de: string;
  para: string;
  porDefecto: string;
  legible: (color: string) => boolean;
  eleccion: Eleccion;
  alCambiar: (eleccion: Eleccion) => void;
  /** Mientras se guarda no se edita: «Colores guardados.» vale para lo que está en pantalla. */
  guardando: boolean;
  referencia?: React.Ref<HTMLInputElement>;
}

/** Un color: con el selector del navegador o escribiendo su código; vacío es «Por defecto». */
function CampoColor({
  titulo,
  de,
  para,
  porDefecto,
  legible,
  eleccion,
  alCambiar,
  guardando,
  referencia,
}: PropiedadesCampoColor) {
  const [salio, setSalio] = useState(false);
  const malEscrito = !tieneFormato(eleccion.texto);
  const noSeLee = !malEscrito && eleccion.color !== null && !legible(eleccion.color);
  const error = noSeLee
    ? MENSAJE_COLOR_NO_SE_LEE
    : malEscrito && (salio || !aMedioEscribir(eleccion.texto))
      ? colorSchema.safeParse(eleccion.texto).error?.issues[0]?.message
      : undefined;

  return (
    <fieldset disabled={guardando} className="min-w-0 space-y-2">
      <legend className="text-cuerpo font-bold text-noche">{titulo}</legend>
      <p className="text-etiqueta text-pizarra">{para}</p>
      <div className="flex items-start gap-3">
        <label className="block shrink-0 text-etiqueta font-semibold text-noche">
          Selector
          <input
            ref={referencia}
            type="color"
            aria-label={`Selector del color ${de}`}
            value={eleccion.color ?? porDefecto}
            onChange={(evento: ChangeEvent<HTMLInputElement>) => alCambiar(desde(evento.target.value))}
            className="mt-1.5 block h-[46px] w-16 cursor-pointer rounded-control border border-borde-campo bg-campo p-1"
          />
        </label>
        <div className="min-w-0 flex-1">
          <CampoTexto
            etiqueta={`Código ${de}`}
            value={eleccion.texto}
            placeholder="Por defecto"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            ayuda={eleccion.texto.trim() === '' ? 'Por defecto' : undefined}
            error={error}
            onChange={(evento) => {
              setSalio(false);
              alCambiar(escrita(evento.target.value, eleccion));
            }}
            onBlur={() => setSalio(true)}
          />
        </div>
      </div>
      {noSeLee && eleccion.color !== null ? (
        <button
          type="button"
          onClick={() => alCambiar(desde(tonoLegibleMasCercano(eleccion.color as string, legible)))}
          aria-label={`Usar un tono más oscuro ${de}`}
          className={ESTILO_BOTON.secundario}
        >
          Usar un tono más oscuro
        </button>
      ) : null}
    </fieldset>
  );
}

const MUESTRA_BOTON =
  'inline-flex min-h-[46px] items-center justify-center rounded-control px-4 text-cuerpo font-semibold text-sobre-aqua shadow-primario';

/** Cómo se verán los dos colores, sin el logo ni ningún dato de la academia (D-29): solo su nombre y el símbolo de Mybra Tech. */
function VistaPrevia({ nombre, botones, encabezados }: { nombre: string; botones: string; encabezados: string }) {
  const variables = variablesDeApariencia({ colorBotones: botones, colorEncabezados: encabezados }) as CSSProperties;
  return (
    <section
      aria-label="Vista previa"
      style={variables}
      className="min-w-0 overflow-hidden rounded-tarjeta border border-borde-suave bg-fondo"
    >
      <div aria-hidden="true" data-franja-de-academia="" className="h-2 bg-encabezado" />
      <div className="space-y-3 p-3">
        <div className="flex items-center gap-3 rounded-control bg-encabezado px-3 py-2 text-sobre-aqua">
          <CuadroDeLogo src={simboloMybraTech} />
          <div className="min-w-0">
            <p className="text-etiqueta font-semibold tracking-wide uppercase">Carnet de alumno</p>
            <p className="font-semibold break-words">{nombre}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <span className={`${MUESTRA_BOTON} bg-aqua-profundo`}>Botón</span>
          <span className={`${MUESTRA_BOTON} bg-aqua-oscuro`}>Con el cursor encima</span>
        </div>
        <p>
          <span className="font-semibold text-aqua-profundo underline underline-offset-2">Enlace de ejemplo</span>
        </p>
        <p className="inline-flex items-center gap-3 rounded-control bg-superficie px-3 py-2 text-sm font-extrabold text-aqua-profundo shadow-menu-activo">
          Opción activa del menú
          <span aria-hidden="true" className="size-2 rounded-full bg-aqua-profundo" />
        </p>
      </div>
    </section>
  );
}
