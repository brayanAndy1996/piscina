import {
  type AsistenciaPorEntrenador,
  type CifrasDeEntrenador,
  NOMBRE_NIVEL,
  type RegistroDeAsistenciaDeEntrenador,
  type RespuestaAsistenciaEntrenadores,
} from '@aquagestion/contratos';
import { formatearFechaCalendario } from '../../lib/fechas';
import { ETIQUETA_ESTADO_LLEGADA } from '../asistencia/mensajes';
import { ETIQUETA_RESULTADO, InsigniaDeResultado } from '../asistencia/entrenadores/resultados';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

/** Las cifras de la tabla «Por entrenador» y de los totales, con los mismos nombres que el Excel y en el mismo orden. */
const CIFRAS: readonly { clave: keyof CifrasDeEntrenador; titulo: string }[] = [
  { clave: 'dictadas', titulo: 'Dictadas' },
  { clave: 'reemplazos', titulo: 'Reemplazos' },
  { clave: 'tardanzas', titulo: 'Tardanzas' },
  { clave: 'faltas', titulo: 'Faltas' },
  { clave: 'faltasReemplazadas', titulo: 'Faltas reemplazadas' },
  { clave: 'particulares', titulo: 'Clases particulares' },
];

const COLUMNAS_POR_ENTRENADOR: readonly Columna<AsistenciaPorEntrenador>[] = [
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  ...CIFRAS.map(({ clave, titulo }) => ({
    titulo,
    numerica: true,
    celda: (fila: AsistenciaPorEntrenador) => String(fila[clave]),
  })),
];

const COLUMNAS_DE_REGISTROS: readonly Columna<RegistroDeAsistenciaDeEntrenador>[] = [
  {
    titulo: 'Fecha',
    celda: (fila) => <span className="whitespace-nowrap">{formatearFechaCalendario(fila.fecha)}</span>,
  },
  {
    titulo: 'Clase',
    celda: (fila) => (
      <span className="block min-w-32">
        <span className="whitespace-nowrap tabular-nums">
          {fila.horaInicio} a {fila.horaFin}
        </span>
        <span className="block text-pizarra">{NOMBRE_NIVEL[fila.clase.nivel]}</span>
      </span>
    ),
  },
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  { titulo: 'Resultado', celda: (fila) => <InsigniaDeResultado resultado={fila.resultado} /> },
  {
    // La hora y «Puntual» o «Tarde» juntas (un reemplazo no lleva lo segundo): así la tabla entra entera en la PC de recepción.
    titulo: 'Llegada',
    celda: (fila) =>
      fila.horaLlegada === null ? (
        '—'
      ) : (
        <span className="block tabular-nums">
          {fila.horaLlegada}
          {fila.estadoLlegada === null ? null : (
            <span className="block text-pizarra">{ETIQUETA_ESTADO_LLEGADA[fila.estadoLlegada]}</span>
          )}
        </span>
      ),
  },
  {
    titulo: 'Método',
    celda: (fila) => (fila.metodo === null ? '—' : fila.metodo === 'QR' ? 'Código QR' : 'Manual'),
  },
  {
    titulo: 'Reemplazado por',
    celda: (fila) => (fila.reemplazadoPor === null ? '—' : nombreCompleto(fila.reemplazadoPor)),
  },
];

/**
 * R6 · Asistencia de entrenadores (spec 035b, criterios 25 y 29): las cifras del periodo arriba y, debajo, las de cada entrenador y cada registro. Es control
 * de puntualidad: no hay sueldos, horas pagadas ni montos (D-02). Las cifras y los estados los da la API.
 */
export function ResultadoAsistenciaEntrenadores({ datos }: { datos: RespuestaAsistenciaEntrenadores }) {
  const { porEntrenador, registros, totales } = datos;
  if (porEntrenador.length === 0 && registros.length === 0) return <SinDatos />;
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Totales del periodo"
        indice={1}
        nota="Control de puntualidad. No calcula pagos. Solo cuentan las clases ya terminadas."
      >
        {CIFRAS.map(({ clave, titulo }) => (
          <Dato key={clave} titulo={titulo}>
            {String(totales[clave])}
          </Dato>
        ))}
      </BloqueDeTotales>

      <Tabla
        titulo="Por entrenador"
        filas={porEntrenador}
        clave={(fila, indice) => `${nombreCompleto(fila.entrenador)}-${indice}`}
        columnas={COLUMNAS_POR_ENTRENADOR}
      />
      {registros.length === 0 ? (
        <p className="tarjeta p-6 text-center text-pizarra">
          No hay clases registradas en el periodo: solo clases particulares.
        </p>
      ) : (
        <Tabla
          titulo="Registros"
          filas={registros}
          clave={(fila, indice) => `${fila.fecha}-${fila.clase.id}-${ETIQUETA_RESULTADO[fila.resultado]}-${indice}`}
          columnas={COLUMNAS_DE_REGISTROS}
        />
      )}
    </div>
  );
}
