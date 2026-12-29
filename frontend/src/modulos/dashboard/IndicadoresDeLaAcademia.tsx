import {
  DIAS_SEMANA,
  type DiaSemana,
  type IngresosPorMetodo,
  NOMBRE_DIA,
  type OcupacionDeHora,
  type RespuestaDashboard,
} from '@aquagestion/contratos';
import { type ReactNode, useId, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  BarraDeProgreso,
  Cargando,
  ESTILO_BOTON,
  estiloSegmento,
  Insignia,
  MontoAnimado,
  retrasoEscalonado,
} from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { formatearSoles } from '../../lib/dinero';
import {
  capitalizar,
  diaDeLaSemanaEnLima,
  formatearFechaHora,
  formatearHora,
  formatearMes,
  nombreDelMes,
} from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { useAnchoDePagina } from '../panel/ancho';
import { useAlPerderSesion } from '../sesion/hooks';
import { useDashboard } from './hooks';

/**
 * La sección «Indicadores de la academia» del inicio del administrador (spec 032, criterios 16 y 19): ingresos de hoy y del mes, alumnos
 * activos, pagos por verificar, alumnos por vencer y ocupación por hora (038b, criterio 35). Todas las cifras las calcula la API; la web solo las muestra y
 * los montos se escriben con `formatearSoles`, sin pasar por coma flotante. Se piden una vez al entrar y con «Actualizar» (DT-6).
 */
export function IndicadoresDeLaAcademia() {
  useAnchoDePagina('amplio');
  const consulta = useDashboard();
  useAlPerderSesion(consulta.error);
  const idTitulo = useId();
  // Ante un 401 o un 403 no queda ninguna cifra a la vista, ni siquiera la de una lectura anterior (criterio 16).
  const sinAcceso = esErrorDeApi(consulta.error, 401) || esErrorDeApi(consulta.error, 403);
  const recienPedida = useRecienPedida(consulta);
  const datos = !sinAcceso && recienPedida ? consulta.data : undefined;

  return (
    <section aria-labelledby={idTitulo} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id={idTitulo} className="titulo-seccion">
          Indicadores de la academia
        </h2>
        {datos !== undefined ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-sm tabular-nums text-pizarra">Datos de las {formatearHora(datos.generadoEn)}</p>
            <button
              type="button"
              onClick={() => void consulta.refetch()}
              disabled={consulta.isFetching}
              className={ESTILO_BOTON.secundario}
            >
              {consulta.isFetching ? 'Actualizando…' : 'Actualizar'}
            </button>
          </div>
        ) : null}
      </div>

      {datos !== undefined ? (
        <>
          {consulta.isError ? (
            <Alerta>No pudimos actualizar los indicadores. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <Bloques datos={datos} />
        </>
      ) : sinAcceso ? (
        <p className="seccion p-5 text-pizarra">No se pueden mostrar los indicadores.</p>
      ) : consulta.isError ? (
        <div className="seccion space-y-3 p-5">
          <p className="font-semibold text-noche">No se pudieron cargar los indicadores</p>
          <button
            type="button"
            onClick={() => void consulta.refetch()}
            disabled={consulta.isFetching}
            className={ESTILO_BOTON.secundario}
          >
            {consulta.isFetching ? 'Reintentando…' : 'Reintentar'}
          </button>
        </div>
      ) : (
        <div className="seccion p-5">
          <Cargando texto="Cargando los indicadores…" textoVisible />
        </div>
      )}
    </section>
  );
}

function Bloques({ datos }: { datos: RespuestaDashboard }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <BloqueIngresos datos={datos} indice={1} />
      <BloqueAlumnosActivos datos={datos} indice={2} />
      <BloquePagosPorVerificar datos={datos} indice={3} />
      <BloqueAlumnosPorVencer datos={datos} indice={4} />
      <BloqueOcupacion horas={datos.ocupacion.horas} indice={5} />
    </div>
  );
}

interface PropiedadesBloque {
  titulo: string;
  indice: number;
  /** El bloque ocupa las dos columnas en tablet y PC. */
  ancho?: boolean;
  children: ReactNode;
}

function Bloque({ titulo, indice, ancho = false, children }: PropiedadesBloque) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={`seccion flex animate-entrar flex-col gap-4 p-5 sm:p-6 ${ancho ? 'sm:col-span-2' : ''}`}
      style={retrasoEscalonado(indice)}
    >
      <h3 id={id} className="titulo-seccion">
        {titulo}
      </h3>
      {children}
    </section>
  );
}

function Enlace({ ruta, texto }: { ruta: string; texto: string }) {
  return (
    <Link to={ruta} className={`${ESTILO_BOTON.secundario} mt-auto self-start`}>
      {texto}
    </Link>
  );
}

function CifraGrande({ children }: { children: ReactNode }) {
  return <p className="text-3xl font-extrabold tabular-nums text-noche">{children}</p>;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ingresos
// ---------------------------------------------------------------------------------------------------------------------

const METODOS = [
  { metodo: 'EFECTIVO', clave: 'efectivo' },
  { metodo: 'YAPE', clave: 'yape' },
  { metodo: 'TRANSFERENCIA', clave: 'transferencia' },
] as const;

function IngresosDelPeriodo({ titulo, ingresos }: { titulo: string; ingresos: IngresosPorMetodo }) {
  return (
    <div className="min-w-0">
      <p className="text-etiqueta font-semibold text-pizarra">{titulo}</p>
      <CifraGrande>
        <MontoAnimado monto={ingresos.total} />
      </CifraGrande>
      <dl className="mt-2 space-y-1 text-sm">
        {METODOS.map(({ metodo, clave }) => (
          <div key={metodo} className="flex items-baseline justify-between gap-3">
            <dt className="text-pizarra">{ETIQUETA_METODO[metodo]}</dt>
            <dd className="font-semibold tabular-nums text-noche">{formatearSoles(ingresos[clave])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function BloqueIngresos({ datos, indice }: { datos: RespuestaDashboard; indice: number }) {
  return (
    <Bloque titulo="Ingresos" indice={indice}>
      <div className="grid gap-5 min-[420px]:grid-cols-2">
        <IngresosDelPeriodo titulo="Hoy" ingresos={datos.ingresos.dia} />
        <IngresosDelPeriodo titulo={capitalizar(formatearMes(datos.mes))} ingresos={datos.ingresos.mes} />
      </div>
      <Enlace ruta="/panel/cajas/dia" texto="Ver cajas del día" />
    </Bloque>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos
// ---------------------------------------------------------------------------------------------------------------------

function BloqueAlumnosActivos({ datos, indice }: { datos: RespuestaDashboard; indice: number }) {
  return (
    <Bloque titulo="Alumnos activos" indice={indice}>
      <div>
        <CifraGrande>{datos.alumnos.activos}</CifraGrande>
        <p className="text-sm text-pizarra">con la mensualidad de {nombreDelMes(datos.mes)} pagada</p>
      </div>
      <Enlace ruta="/panel/mensualidades" texto="Ver mensualidades" />
    </Bloque>
  );
}

/** «27 de diciembre» a partir de `2026-12-27`. Es texto: no pasa por zona horaria. */
function diaEnPalabras(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-');
  return anio && mes && dia ? `${Number(dia)} de ${nombreDelMes(`${anio}-${mes}`)}` : fecha;
}

function BloqueAlumnosPorVencer({ datos, indice }: { datos: RespuestaDashboard; indice: number }) {
  const { porVencer, porVencerDesde } = datos.alumnos;
  return (
    <Bloque titulo="Alumnos por vencer" indice={indice}>
      <div>
        <CifraGrande>{porVencer}</CifraGrande>
        {datos.hoy < porVencerDesde ? (
          <p className="text-sm text-pizarra">Se cuentan desde el {diaEnPalabras(porVencerDesde)}</p>
        ) : (
          <p className="text-sm text-pizarra">con la mensualidad por vencer</p>
        )}
      </div>
      <Enlace ruta="/panel/mensualidades?estado=POR_VENCER" texto="Ver los alumnos por vencer" />
    </Bloque>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Pagos por verificar
// ---------------------------------------------------------------------------------------------------------------------

function BloquePagosPorVerificar({ datos, indice }: { datos: RespuestaDashboard; indice: number }) {
  const { cantidad, monto, masAntiguoEn } = datos.pagosPorVerificar;
  return (
    <Bloque titulo="Pagos por verificar" indice={indice}>
      <div>
        <CifraGrande>{cantidad}</CifraGrande>
        {cantidad > 0 ? (
          <>
            <p className="font-semibold tabular-nums text-noche">{formatearSoles(monto)}</p>
            {masAntiguoEn !== null ? (
              <p className="text-sm text-pizarra">El más antiguo espera desde el {formatearFechaHora(masAntiguoEn)}</p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-pizarra">Ninguno por verificar</p>
        )}
      </div>
      <Enlace ruta="/panel/pagos" texto="Ir a la bandeja" />
    </Bloque>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Ocupación por hora
// ---------------------------------------------------------------------------------------------------------------------

function FilaDeHora({ hora }: { hora: OcupacionDeHora }) {
  const { cupo, ocupados } = hora;
  const llena = cupo !== null && hora.libres === 0;
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Link
          to={`/panel/alumnos?dia=${hora.diaSemana}&hora=${encodeURIComponent(hora.horaInicio)}`}
          className="inline-flex min-h-11 min-w-0 items-center rounded-control font-semibold tabular-nums text-noche underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
        >
          {hora.horaInicio} a {hora.horaFin}
          <span className="sr-only">: ver los alumnos del {NOMBRE_DIA[hora.diaSemana].toLowerCase()}</span>
        </Link>
        {llena ? <Insignia color="ambar">Llena</Insignia> : null}
      </div>
      {cupo === null ? (
        <p className="text-sm tabular-nums text-pizarra">
          Cerrada · {ocupados} {ocupados === 1 ? 'ocupado' : 'ocupados'}
        </p>
      ) : (
        <BarraDeProgreso
          etiqueta="Ocupados"
          texto={`${ocupados} de ${cupo}`}
          porcentaje={cupo > 0 ? (ocupados / cupo) * 100 : 0}
          color={llena ? 'atencion' : 'aqua'}
        />
      )}
    </li>
  );
}

/** Un día a la vez en el celular, con su selector; en la PC, todos los días (RNF-01). Es el mismo marcado: el CSS oculta los otros. */
function BloqueOcupacion({ horas, indice }: { horas: readonly OcupacionDeHora[]; indice: number }) {
  const dias = DIAS_SEMANA.filter((dia) => horas.some((hora) => hora.diaSemana === dia));
  const [elegido, setElegido] = useState<DiaSemana | null>(null);
  const hoy = diaDeLaSemanaEnLima();
  const diaMovil = dias.find((dia) => dia === elegido) ?? dias.find((dia) => dia === hoy) ?? dias[0];
  return (
    <Bloque titulo="Ocupación por hora" indice={indice} ancho>
      {dias.length === 0 ? (
        <p className="text-pizarra">No hay horas abiertas ni alumnos este mes.</p>
      ) : (
        <>
          <div
            role="group"
            aria-label="Día de la ocupación"
            className="hundido grid grid-cols-3 gap-1.5 p-1.5 md:hidden"
          >
            {dias.map((dia) => (
              <button
                key={dia}
                type="button"
                onClick={() => setElegido(dia)}
                aria-pressed={dia === diaMovil}
                className={estiloSegmento(dia === diaMovil, true)}
              >
                {NOMBRE_DIA[dia]}
              </button>
            ))}
          </div>
          <div className="grid gap-x-8 gap-y-4 md:grid-cols-2 lg:grid-cols-3">
            {dias.map((dia) => (
              <div key={dia} className={`min-w-0 ${dia === diaMovil ? '' : 'hidden md:block'}`}>
                <h4 className="text-etiqueta font-semibold text-pizarra">{NOMBRE_DIA[dia]}</h4>
                <ul aria-label={`Horas del ${NOMBRE_DIA[dia].toLowerCase()}`} className="divide-y divide-separador">
                  {horas
                    .filter((hora) => hora.diaSemana === dia)
                    .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio))
                    .map((hora) => (
                      <FilaDeHora key={hora.horaInicio} hora={hora} />
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
      <Enlace ruta="/panel/configuracion#cupos-por-hora" texto="Cambiar los cupos" />
    </Bloque>
  );
}
