import {
  type MesDeAsistenciaDeAlumno,
  NOMBRE_NIVEL,
  type RespuestaAsistenciaAlumno,
  type TotalesDeAsistenciaDeAlumno,
} from '@aquagestion/contratos';
import { Insignia, retrasoEscalonado } from '../../componentes/ui';
import { formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { COLOR_ESTADO_ALUMNO, ETIQUETA_ESTADO_ALUMNO } from '../carnet/etiquetas';
import { textoDeClasesUsadas } from '../mensualidades/etiquetas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { mesEnPalabras, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

type Registro = MesDeAsistenciaDeAlumno['registros'][number];

/** Las marcas de una asistencia o falta en palabras (034, criterio 19; 043b): recuperación de cierre, recuperación agendada, clase extra (045a), otro horario, sin pago y registro posterior. */
function marcasDe(registro: Registro): string[] {
  const marcas: string[] = [];
  if (registro.recuperacion) marcas.push('Recuperación de cierre');
  if (registro.recuperacionAgendada) marcas.push('Recuperación agendada');
  if (registro.claseExtra) marcas.push('Clase extra');
  if (registro.tipo === 'ASISTENCIA') {
    if (registro.fueraDeHorario) marcas.push('Otro horario');
    if (registro.sinPago) marcas.push('Sin pago');
    if (registro.registroPosterior) marcas.push('Registro posterior');
    if (registro.faltaCubierta) marcas.push('Cubrió una falta');
  }
  return marcas;
}

const COLUMNAS_DE_REGISTRO: readonly Columna<Registro>[] = [
  {
    titulo: 'Fecha',
    celda: (registro) => <span className="whitespace-nowrap">{formatearFechaCalendario(registro.fecha)}</span>,
  },
  { titulo: 'Clase', celda: (registro) => `${registro.clase.horaInicio} a ${registro.clase.horaFin}` },
  {
    titulo: 'Resultado',
    celda: (registro) =>
      registro.tipo === 'FALTA' ? (
        <Insignia color="rojo">Falta</Insignia>
      ) : (
        <Insignia color={registro.estadoLlegada === 'PUNTUAL' ? 'verde' : 'ambar'}>
          {registro.estadoLlegada === 'PUNTUAL' ? 'Puntual' : 'Tarde'}
        </Insignia>
      ),
  },
  {
    titulo: 'Llegada',
    numerica: true,
    celda: (registro) => (registro.tipo === 'ASISTENCIA' ? registro.horaLlegada : '—'),
  },
  {
    titulo: 'Método',
    celda: (registro) => (registro.tipo === 'ASISTENCIA' ? (registro.metodo === 'QR' ? 'QR' : 'Manual') : '—'),
  },
  { titulo: 'Notas', celda: (registro) => marcasDe(registro).join(' · ') || '—' },
];

/** Los seis totales de asistencia: del periodo o de un mes. */
function DatosDeTotales({ totales }: { totales: TotalesDeAsistenciaDeAlumno }) {
  return (
    <>
      <Dato titulo="Asistencias">{String(totales.asistencias)}</Dato>
      <Dato titulo="Puntuales">{String(totales.puntuales)}</Dato>
      <Dato titulo="Tarde">{String(totales.tardes)}</Dato>
      <Dato titulo="Faltas">{String(totales.faltas)}</Dato>
      <Dato titulo="Con el QR">{String(totales.qr)}</Dato>
      <Dato titulo="De forma manual">{String(totales.manuales)}</Dato>
    </>
  );
}

function BloqueDelMes({ mes, indice }: { mes: MesDeAsistenciaDeAlumno; indice: number }) {
  const nombreDelMes = mesEnPalabras(mes.mes);
  const matricula =
    mes.matricula === null
      ? 'Sin mensualidad este mes.'
      : `${textoDeClasesUsadas(mes.matricula.clasesUsadas, mes.matricula.clasesTotales)} · Le quedan ${mes.matricula.clasesRestantes}.`;
  return (
    <div className="space-y-3">
      <BloqueDeTotales titulo={nombreDelMes} indice={indice} nota={matricula}>
        <DatosDeTotales totales={mes.totales} />
      </BloqueDeTotales>
      {mes.registros.length === 0 ? (
        <p className="text-pizarra">Sin asistencias ni faltas en {formatearMes(mes.mes)}.</p>
      ) : (
        <Tabla
          titulo={`Registros de ${nombreDelMes}`}
          filas={mes.registros}
          clave={(_registro, posicion) => String(posicion)}
          columnas={COLUMNAS_DE_REGISTRO}
        />
      )}
    </div>
  );
}

/**
 * R5 · Asistencia por alumno (spec 034, criterios 19 y 36): el alumno y los totales del periodo arriba, y un bloque por mes con la matrícula, sus totales y la
 * tabla de cada asistencia y falta. Los registros y la matrícula son los de la ficha (009b): aquí solo se muestran.
 */
export function ResultadoAsistenciaAlumno({ datos }: { datos: RespuestaAsistenciaAlumno }) {
  const { alumno, totales } = datos;
  const sinRegistros = datos.meses.every((mes) => mes.registros.length === 0);
  return (
    <div className="space-y-5">
      <section className="tarjeta animate-entrar space-y-1 p-4 sm:p-5" style={retrasoEscalonado(0)}>
        <h3 className="titulo-tarjeta">{nombreCompleto(alumno)}</h3>
        <p className="flex flex-wrap items-center gap-2 text-pizarra">
          <span>Nivel {NOMBRE_NIVEL[alumno.nivel]}</span>
          <Insignia color={COLOR_ESTADO_ALUMNO[alumno.estado]}>{ETIQUETA_ESTADO_ALUMNO[alumno.estado]}</Insignia>
        </p>
      </section>
      {sinRegistros ? (
        <SinDatos />
      ) : (
        <>
          <BloqueDeTotales titulo="Totales del periodo" indice={1}>
            <DatosDeTotales totales={totales} />
          </BloqueDeTotales>
          {datos.meses.map((mes, posicion) => (
            <BloqueDelMes key={mes.mes} mes={mes} indice={posicion + 2} />
          ))}
        </>
      )}
    </div>
  );
}
