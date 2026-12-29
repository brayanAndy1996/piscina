// Generador de los datos inventados de las pruebas de carga (spec 026, criterios 12 a 18). Es puro: no abre ninguna conexión ni usa el reloj
// ni la zona del servidor; todo sale de una semilla y de `ahora` (Lima). Con la misma semilla, el mismo `ahora` truncado a la franja y los
// mismos parámetros produce los mismos DNIs, nombres, repartos, clases elegidas y asistencias (criterio 16). Los UUID y los tokens los pone
// quien escribe en la base (`sembrar.ts`).
import { fechaEnLima, horaEnLima } from '../src/comun/fechas';

// ---------------------------------------------------------------------------------------------------------------------------------
// Parámetros
// ---------------------------------------------------------------------------------------------------------------------------------

export const SEMILLA_POR_DEFECTO = 2026;
export const ACADEMIAS_POR_DEFECTO = 5;
export const ALUMNOS_POR_DEFECTO = 2000;
export const MESES_DE_HISTORIA_POR_DEFECTO = 12;
export const ACADEMIAS_MINIMAS = 3;
export const ACADEMIAS_MAXIMAS = 5;
export const ALUMNOS_MINIMOS = 100;
export const ALUMNOS_MAXIMOS = 10_000;
export const MESES_DE_HISTORIA_MAXIMOS = 24;

/** El reparto por defecto de 2 000 alumnos según cuántas academias se pidan (criterio 12; DR-4: con 3 academias, 1 000, 600 y 400). */
export const PESOS_DE_ACADEMIAS: Readonly<Record<number, readonly number[]>> = {
  3: [1000, 600, 400],
  4: [800, 600, 350, 250],
  5: [700, 500, 400, 250, 150],
};

export interface ParametrosDeSiembra {
  readonly semilla: number;
  /** El instante de referencia: define el mes en curso, hoy y la franja pico (en Lima). */
  readonly ahora: Date;
  readonly academias: number;
  readonly alumnos: number;
  readonly mesesDeHistoria: number;
}

export function parametrosPorDefecto(ahora: Date): ParametrosDeSiembra {
  return {
    semilla: SEMILLA_POR_DEFECTO,
    ahora,
    academias: ACADEMIAS_POR_DEFECTO,
    alumnos: ALUMNOS_POR_DEFECTO,
    mesesDeHistoria: MESES_DE_HISTORIA_POR_DEFECTO,
  };
}

/** Problemas de los parámetros (vacío si valen). */
export function problemasDeParametros(p: ParametrosDeSiembra): string[] {
  const problemas: string[] = [];
  if (!Number.isInteger(p.semilla) || p.semilla < 0 || p.semilla > 0xffffffff) {
    problemas.push('--semilla debe ser un entero de 0 a 4294967295.');
  }
  if (!Number.isInteger(p.academias) || p.academias < ACADEMIAS_MINIMAS || p.academias > ACADEMIAS_MAXIMAS) {
    problemas.push(`--academias debe ser un entero de ${ACADEMIAS_MINIMAS} a ${ACADEMIAS_MAXIMAS}.`);
  }
  if (!Number.isInteger(p.alumnos) || p.alumnos < ALUMNOS_MINIMOS || p.alumnos > ALUMNOS_MAXIMOS) {
    problemas.push(`--alumnos debe ser un entero de ${ALUMNOS_MINIMOS} a ${ALUMNOS_MAXIMOS}.`);
  }
  if (!Number.isInteger(p.mesesDeHistoria) || p.mesesDeHistoria < 0 || p.mesesDeHistoria > MESES_DE_HISTORIA_MAXIMOS) {
    problemas.push(`--meses-historia debe ser un entero de 0 a ${MESES_DE_HISTORIA_MAXIMOS}.`);
  }
  if (Number.isNaN(p.ahora.getTime())) problemas.push('--ahora no es una fecha válida.');
  return problemas;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Números al azar con semilla
// ---------------------------------------------------------------------------------------------------------------------------------

export type Aleatorio = () => number;

/** mulberry32: un generador de 32 bits pequeño y rápido, de 0 (incluido) a 1 (excluido). */
export function mulberry32(semilla: number): Aleatorio {
  let estado = semilla >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a de 32 bits sobre un texto: mezcla la semilla con las claves de cada flujo para que no dependan del orden de uso. */
export function hashDeTexto(texto: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Un flujo independiente por cada combinación de claves (por ejemplo, la academia y el alumno). */
export function rngDe(semilla: number, ...claves: readonly (string | number)[]): Aleatorio {
  return mulberry32(hashDeTexto(`${semilla}|${claves.join('|')}`));
}

/** Un entero de `minimo` a `maximo`, los dos incluidos. */
export function entero(rng: Aleatorio, minimo: number, maximo: number): number {
  return minimo + Math.floor(rng() * (maximo - minimo + 1));
}

export function elegir<T>(rng: Aleatorio, lista: readonly T[]): T {
  const elegido = lista[Math.floor(rng() * lista.length)];
  if (elegido === undefined) throw new Error('No se puede elegir de una lista vacía.');
  return elegido;
}

export function elegirConPeso<T>(rng: Aleatorio, opciones: readonly { readonly valor: T; readonly peso: number }[]): T {
  const total = opciones.reduce((suma, opcion) => suma + opcion.peso, 0);
  let punto = rng() * total;
  for (const opcion of opciones) {
    punto -= opcion.peso;
    if (punto < 0) return opcion.valor;
  }
  const ultima = opciones[opciones.length - 1];
  if (!ultima) throw new Error('No se puede elegir sin opciones.');
  return ultima.valor;
}

export function barajar<T>(rng: Aleatorio, lista: readonly T[]): T[] {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = copia[i] as T;
    copia[i] = copia[j] as T;
    copia[j] = a;
  }
  return copia;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Reparto (criterio 12)
// ---------------------------------------------------------------------------------------------------------------------------------

/** Reparte `total` alumnos entre `academias` en proporción a los pesos por defecto, redondeando sin perder el total (resto mayor). */
export function repartirAlumnos(total: number, academias: number): number[] {
  const pesos = PESOS_DE_ACADEMIAS[academias];
  if (!pesos) throw new Error(`No hay reparto definido para ${academias} academias.`);
  const suma = pesos.reduce((a, b) => a + b, 0);
  const cuotas = pesos.map((peso, indice) => {
    const exacto = (total * peso) / suma;
    return { indice, base: Math.floor(exacto), resto: exacto - Math.floor(exacto) };
  });
  let faltan = total - cuotas.reduce((a, cuota) => a + cuota.base, 0);
  const porResto = [...cuotas].sort((a, b) => b.resto - a.resto || a.indice - b.indice);
  for (const cuota of porResto) {
    if (faltan <= 0) break;
    cuota.base += 1;
    faltan -= 1;
  }
  return cuotas.map((cuota) => cuota.base);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Nombres inventados (criterio 17)
// ---------------------------------------------------------------------------------------------------------------------------------

const NOMBRES_DE_VARON = [
  'Luis',
  'Carlos',
  'Jorge',
  'Miguel',
  'Diego',
  'Andrés',
  'Mateo',
  'Sebastián',
  'Gabriel',
  'Renzo',
  'Álvaro',
  'Fabián',
  'Joaquín',
  'Adrián',
  'Bruno',
  'Camilo',
  'Daniel',
  'Esteban',
  'Gonzalo',
  'Héctor',
  'Iván',
  'Julio',
  'Leonardo',
  'Marco',
  'Nicolás',
  'Óscar',
  'Pablo',
  'Rodrigo',
  'Santiago',
  'Tomás',
];

const NOMBRES_DE_MUJER = [
  'María',
  'Lucía',
  'Valeria',
  'Camila',
  'Sofía',
  'Daniela',
  'Fernanda',
  'Gabriela',
  'Isabel',
  'Jimena',
  'Karla',
  'Luciana',
  'Mariana',
  'Natalia',
  'Paula',
  'Renata',
  'Rosa',
  'Silvia',
  'Teresa',
  'Valentina',
  'Ximena',
  'Andrea',
  'Carolina',
  'Diana',
  'Elena',
  'Flor',
  'Graciela',
  'Helena',
  'Irene',
  'Julia',
];

/** Apellidos paternos comunes e inventados: una sola palabra, y distintos de todos los maternos. */
const APELLIDOS_PATERNOS = [
  'Alvarado',
  'Benítez',
  'Cabrera',
  'Delgado',
  'Escobar',
  'Fuentes',
  'Guerrero',
  'Herrera',
  'Ibarra',
  'Jiménez',
  'Lazo',
  'Maldonado',
  'Navarro',
  'Ochoa',
  'Palacios',
  'Quiroga',
  'Rivera',
  'Salazar',
  'Tapia',
  'Urbina',
  'Valdivia',
  'Zegarra',
  'Aguirre',
  'Bustamante',
  'Calderón',
  'Dávila',
  'Estrada',
  'Figueroa',
  'Galarza',
  'Hinostroza',
  'Infantes',
  'Lozano',
  'Montoya',
  'Núñez',
  'Olivera',
  'Paredes',
  'Quintana',
  'Revilla',
  'Sandoval',
  'Torres',
];

/**
 * Los apellidos maternos de cada academia: una lista propia y disjunta de las demás (criterio 17), para que el criterio 40 reconozca de
 * qué academia es una persona por su apellido materno (la última palabra de `apellidos`).
 */
export const APELLIDOS_MATERNOS_POR_ACADEMIA: readonly (readonly string[])[] = [
  ['Huamán', 'Quispe', 'Flores', 'Rojas', 'Mendoza', 'Castillo', 'Ramos', 'Gutiérrez', 'Vásquez', 'Espinoza'],
  ['Chávez', 'Cárdenas', 'Soto', 'Vega', 'Paz', 'Cruz', 'Luna', 'Salas', 'Ríos', 'Campos'],
  ['Medina', 'Aliaga', 'Bernal', 'Cornejo', 'Durand', 'Farfán', 'Granda', 'Haro', 'Ledesma', 'Mamani'],
  ['Nolasco', 'Ortega', 'Peralta', 'Quiñones', 'Rosales', 'Saavedra', 'Tello', 'Ugarte', 'Valverde', 'Yupanqui'],
  ['Zavala', 'Arana', 'Barrios', 'Cuba', 'Delacruz', 'Enciso', 'Fernández', 'Gamarra', 'Huerta', 'Ynga'],
];

export function apellidosMaternosDe(indiceDeAcademia: number): readonly string[] {
  const lista = APELLIDOS_MATERNOS_POR_ACADEMIA[indiceDeAcademia];
  if (!lista) throw new Error(`No hay lista de apellidos para la academia ${indiceDeAcademia + 1}.`);
  return lista;
}

/** El apellido materno de un texto de `apellidos` (la última palabra). */
export function apellidoMaternoDe(apellidos: string): string {
  const palabras = apellidos.trim().split(/\s+/);
  return palabras[palabras.length - 1] ?? '';
}

function sinTildes(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export interface PersonaGenerada {
  readonly dni: string;
  readonly nombres: string;
  readonly apellidos: string;
}

function nombreCompleto(rng: Aleatorio, indiceDeAcademia: number): { nombres: string; apellidos: string } {
  const lista = rng() < 0.5 ? NOMBRES_DE_VARON : NOMBRES_DE_MUJER;
  const primero = elegir(rng, lista);
  const nombres = rng() < 0.3 ? `${primero} ${elegir(rng, lista)}` : primero;
  const apellidos = `${elegir(rng, APELLIDOS_PATERNOS)} ${elegir(rng, apellidosMaternosDe(indiceDeAcademia))}`;
  return { nombres, apellidos };
}

/** Un DNI inventado de 8 dígitos que no está en `usados` (lo agrega). */
function dniNuevo(rng: Aleatorio, usados: Set<string>): string {
  for (let intento = 0; intento < 1000; intento += 1) {
    const dni = String(10_000_000 + Math.floor(rng() * 90_000_000));
    if (!usados.has(dni)) {
      usados.add(dni);
      return dni;
    }
  }
  throw new Error('No se pudo generar un DNI nuevo.');
}

function telefonoInventado(rng: Aleatorio): string {
  const tres = () => String(entero(rng, 100, 999));
  return `9${entero(rng, 10, 99)} ${tres()} ${tres()}`;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Calendario en Lima (sin depender de la zona del servidor)
// ---------------------------------------------------------------------------------------------------------------------------------

/** Lo máximo de cada tipo de multimedia vencida que se siembra por academia: dos tipos suman 200, `LIMITE_DE_LA_VUELTA` de la tarea de limpieza. */
export const MULTIMEDIA_VENCIDA_MAXIMA_POR_TIPO = 100;
export const MULTIMEDIA_VENCIDA_MINIMA_POR_TIPO = 5;

/**
 * La multimedia vencida que se siembra en una academia (026b, criterio 37), para que la limpieza tenga trabajo: fotos `SUBIENDO` cuya subida venció (la
 * limpieza las descarta y borra sus archivos) y fotos `ELIMINADA` con sus archivos sin borrar. Una de cada tipo por cada 10 alumnos, entre 5 y 100 de cada
 * una: una vuelta llena (200 filas) en las academias grandes, que es el peor caso de una vuelta.
 */
export function multimediaVencidaDeLaAcademia(alumnos: number): { subiendo: number; eliminadas: number } {
  const porTipo = Math.min(
    MULTIMEDIA_VENCIDA_MAXIMA_POR_TIPO,
    Math.max(MULTIMEDIA_VENCIDA_MINIMA_POR_TIPO, Math.round(alumnos / 10)),
  );
  return { subiendo: porTipo, eliminadas: porTipo };
}

export interface MesDelCalendario {
  readonly anio: number;
  readonly mes: number;
}

export function sumarMeses(base: MesDelCalendario, meses: number): MesDelCalendario {
  const indice = base.anio * 12 + (base.mes - 1) + meses;
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
}

export function diasDelMes({ anio, mes }: MesDelCalendario): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

export function textoDeFecha(anio: number, mes: number, dia: number): string {
  return `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** El día de la semana de una fecha de calendario, de 1 (lunes) a 7 (domingo), como lo guarda `clases.dia_semana`. */
export function diaIso(anio: number, mes: number, dia: number): number {
  const dow = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** Hoy en Lima: la fecha de calendario, su día de la semana y la hora y los minutos. */
export function momentoEnLima(ahora: Date): {
  anio: number;
  mes: number;
  dia: number;
  diaSemana: number;
  hora: number;
  minutos: number;
  fecha: string;
} {
  const { anio, mes, dia } = fechaEnLima(ahora);
  const [hora = 0, minutos = 0] = horaEnLima(ahora).split(':').map(Number);
  return { anio, mes, dia, diaSemana: diaIso(anio, mes, dia), hora, minutos, fecha: textoDeFecha(anio, mes, dia) };
}

export const PRIMERA_HORA = 8;
export const ULTIMA_HORA = 19;
export const HORAS_DE_CLASE: readonly number[] = Array.from(
  { length: ULTIMA_HORA - PRIMERA_HORA + 1 },
  (_, i) => PRIMERA_HORA + i,
);
export const DIAS_DE_CLASE: readonly number[] = [1, 2, 3, 4, 5, 6];
export const NIVELES = ['BASICO', 'INTERMEDIO', 'AVANZADO'] as const;
export type Nivel = (typeof NIVELES)[number];

/** Los minutos antes del fin de una franja desde los que la siembra pasa a la franja siguiente (criterio 15). */
export const MINUTOS_MINIMOS_DE_FRANJA = 20;
/** El último minuto del día (08:00 a 19:40 de Lima, ambos incluidos) en que hay franja pico. */
export const ULTIMO_MINUTO_CON_FRANJA = 19 * 60 + 40;

export interface FranjaPico {
  readonly diaSemana: number;
  readonly hora: number;
  /** La fecha de hoy en Lima. */
  readonly fecha: string;
}

/**
 * La franja pico de `ahora` (criterio 15): la franja en curso de hoy en Lima o, si le quedan menos de 20 minutos, la siguiente.
 * `null` en domingo y fuera de 08:00 a 19:40 de Lima.
 */
export function franjaPicoDe(ahora: Date): FranjaPico | null {
  const m = momentoEnLima(ahora);
  if (m.diaSemana === 7) return null;
  const minutoDelDia = m.hora * 60 + m.minutos;
  if (minutoDelDia < PRIMERA_HORA * 60 || minutoDelDia > ULTIMO_MINUTO_CON_FRANJA) return null;
  const hora = 60 - m.minutos < MINUTOS_MINIMOS_DE_FRANJA ? m.hora + 1 : m.hora;
  if (hora > ULTIMA_HORA) return null;
  return { diaSemana: m.diaSemana, hora, fecha: m.fecha };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Planes y horario
// ---------------------------------------------------------------------------------------------------------------------------------

export interface PlanGenerado {
  readonly nombre: string;
  readonly vecesPorSemana: number;
  readonly clasesPorMes: number;
  /** Soles enteros con dos decimales; ya incluyen IGV (D-03). */
  readonly precio: string;
}

export const PLANES: readonly PlanGenerado[] = [
  { nombre: '2 veces por semana', vecesPorSemana: 2, clasesPorMes: 8, precio: '100.00' },
  { nombre: '3 veces por semana', vecesPorSemana: 3, clasesPorMes: 12, precio: '130.00' },
  { nombre: '5 veces por semana', vecesPorSemana: 5, clasesPorMes: 20, precio: '190.00' },
];

/** Los días de la semana que puede usar cada plan (índice del plan → los patrones posibles). */
export const PATRONES_DE_DIAS: readonly (readonly (readonly number[])[])[] = [
  [
    [2, 4],
    [3, 6],
    [1, 4],
  ],
  [
    [1, 3, 5],
    [2, 4, 6],
  ],
  [[1, 2, 3, 4, 5]],
];

const PESO_DE_PLANES = [30, 50, 20];

/** Las franjas de la tarde (16:00 a 19:00) concentran el 60 % de los alumnos (P-3). */
const HORAS_DE_LA_TARDE: readonly number[] = [16, 17, 18];
const PESO_DE_LA_TARDE = 0.6;

export function claveDeClase(nivel: Nivel, dia: number, hora: number): string {
  return `${nivel}|${dia}|${hora}`;
}

export interface ClaseGenerada {
  readonly nivel: Nivel;
  readonly diaSemana: number;
  readonly hora: number;
  /** Índice del entrenador en `personal.entrenadores`. */
  readonly entrenador: number;
}

/** El cupo de una hora (038b): igual todos los días y para todos los niveles. */
export interface CupoGenerado {
  readonly hora: number;
  readonly cupo: number;
}

export interface AlumnoGenerado {
  readonly indice: number;
  readonly dni: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly fechaNacimiento: string;
  readonly telefono: string;
  readonly correo: string;
  readonly nivel: Nivel;
  /** Índice en `PLANES`. */
  readonly plan: number;
  readonly dias: readonly number[];
  readonly hora: number;
  /** `VIGENTE` (85 %), `VENCIDO` (10 %: sin matrícula del mes) o `PENDIENTE` (5 %: Yape en verificación). */
  readonly situacion: 'VIGENTE' | 'VENCIDO' | 'PENDIENTE';
  readonly enFranjaPico: boolean;
  /** Cuántos meses anteriores al actual tiene de historia (0 a `mesesDeHistoria`). */
  readonly mesesDeHistoria: number;
  readonly debeCambiarClave: boolean;
  /** Si comparte el DNI con un alumno de `carga-1` (D-28): el índice de ese alumno. */
  readonly dniCompartidoCon: number | null;
  readonly apoderado:
    (PersonaGenerada & { readonly telefono: string; readonly parentesco: 'PADRE' | 'MADRE' | 'OTRO_APODERADO' }) | null;
}

export interface PersonalGenerado {
  readonly admin: PersonaGenerada;
  readonly secretarias: readonly PersonaGenerada[];
  readonly entrenadores: readonly PersonaGenerada[];
}

export interface AcademiaGenerada {
  /** De 0 a 4. */
  readonly indice: number;
  readonly nombreCorto: string;
  readonly nombre: string;
  readonly apellidosMaternos: readonly string[];
  readonly personal: PersonalGenerado;
  readonly clases: readonly ClaseGenerada[];
  readonly cupos: readonly CupoGenerado[];
  readonly alumnos: readonly AlumnoGenerado[];
}

export interface SiembraGenerada {
  readonly parametros: ParametrosDeSiembra;
  readonly franjaPico: FranjaPico | null;
  readonly mesActual: MesDelCalendario;
  /** Hoy en Lima (`AAAA-MM-DD`). */
  readonly hoy: string;
  readonly academias: readonly AcademiaGenerada[];
}

/** Cuántos entrenadores tiene una academia: uno por cada 50 alumnos, y al menos 3 (criterio 13). */
export function cantidadDeEntrenadores(alumnos: number): number {
  return Math.max(3, Math.ceil(alumnos / 50));
}

/** Los alumnos de la franja pico de una academia: el 15 % de los alumnos, con el tope de lo que caben en sus tres clases (criterio 15). El cupo de la hora pico es ese tope. */
export function alumnosEnFranjaPico(alumnos: number): number {
  return Math.min(Math.round(alumnos * 0.15), 3 * 50);
}

function aforosPosibles(alumnos: number): readonly number[] {
  if (alumnos <= 300) return [20, 25, 30, 35, 40, 50];
  if (alumnos <= 800) return [30, 35, 40, 45, 50];
  return [50];
}

/** El cupo de cada hora: el de sus tres clases juntas (una por nivel). La hora pico admite las tres llenas. */
function armarCupos(
  semilla: number,
  indiceDeAcademia: number,
  alumnos: number,
  franja: FranjaPico | null,
): CupoGenerado[] {
  const rng = rngDe(semilla, 'cupos', indiceDeAcademia);
  const aforos = aforosPosibles(alumnos);
  return HORAS_DE_CLASE.map((hora) => ({
    hora,
    cupo: NIVELES.length * (franja && hora === franja.hora ? 50 : elegir(rng, aforos)),
  }));
}

function armarClases(entrenadores: number): ClaseGenerada[] {
  const clases: ClaseGenerada[] = [];
  for (const diaSemana of DIAS_DE_CLASE) {
    for (const hora of HORAS_DE_CLASE) {
      NIVELES.forEach((nivel, indiceDeNivel) => {
        // Tres entrenadores distintos en la misma franja (el índice único de entrenador y bloque de la 004).
        const entrenador = (diaSemana * 7 + hora + indiceDeNivel) % entrenadores;
        clases.push({ nivel, diaSemana, hora, entrenador });
      });
    }
  }
  return clases;
}

/** Un `ErrorDeCapacidad` dice que el horario sembrado no tiene lugar para tantos alumnos: se baja `--alumnos` o se sube `--academias`. */
export class ErrorDeCapacidad extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorDeCapacidad';
  }
}

function añadir(mapa: Map<string, number>, clave: string, cantidad = 1): void {
  mapa.set(clave, (mapa.get(clave) ?? 0) + cantidad);
}

export function claveDeHora(dia: number, hora: number): string {
  return `${dia}|${hora}`;
}

/**
 * La ocupación de cada hora (día y hora) con los alumnos de la academia, de todos los niveles, para un mes cualquiera: todos los alumnos con matrícula
 * de ese mes ocupan las mismas horas (criterio 13: ninguna hora pasa su cupo en ningún mes).
 */
export function ocupacionPorHora(academia: AcademiaGenerada): Map<string, number> {
  const ocupacion = new Map<string, number>();
  for (const alumno of academia.alumnos) {
    for (const dia of alumno.dias) añadir(ocupacion, claveDeHora(dia, alumno.hora));
  }
  return ocupacion;
}

/** Las horas que pasan su cupo (vacío si el horario es válido). */
export function horasQuePasanSuCupo(academia: AcademiaGenerada): string[] {
  const cupos = new Map(academia.cupos.map((fila) => [fila.hora, fila.cupo]));
  const pasan: string[] = [];
  for (const [clave, ocupada] of ocupacionPorHora(academia)) {
    const [dia = '', hora = ''] = clave.split('|');
    const cupo = cupos.get(Number(hora)) ?? 0;
    if (ocupada > cupo) pasan.push(`día ${dia} ${hora}:00 (${ocupada} de ${cupo})`);
  }
  return pasan;
}

function fechaDeNacimiento(rng: Aleatorio, anioActual: number): { fecha: string; edad: number } {
  const menor = rng() < 0.45;
  const edad = menor ? entero(rng, 6, 17) : entero(rng, 18, 55);
  return { fecha: textoDeFecha(anioActual - edad - 1, entero(rng, 1, 12), entero(rng, 1, 28)), edad };
}

/** Los pares (plan, patrón de días) que incluyen un día, con el peso del plan. */
function opcionesConDia(dia: number): { valor: { plan: number; dias: readonly number[] }; peso: number }[] {
  const opciones: { valor: { plan: number; dias: readonly number[] }; peso: number }[] = [];
  PATRONES_DE_DIAS.forEach((patrones, plan) => {
    for (const dias of patrones) {
      if (dias.includes(dia))
        opciones.push({ valor: { plan, dias }, peso: (PESO_DE_PLANES[plan] ?? 1) / patrones.length });
    }
  });
  return opciones;
}

function horaAlAzar(rng: Aleatorio): number {
  if (rng() < PESO_DE_LA_TARDE) return elegir(rng, HORAS_DE_LA_TARDE);
  return elegir(
    rng,
    HORAS_DE_CLASE.filter((hora) => !HORAS_DE_LA_TARDE.includes(hora)),
  );
}

interface Ubicacion {
  readonly nivel: Nivel;
  readonly plan: number;
  readonly dias: readonly number[];
  readonly hora: number;
}

function cabe(ocupacion: Map<string, number>, cupos: Map<number, number>, u: Ubicacion): boolean {
  return u.dias.every((dia) => (ocupacion.get(claveDeHora(dia, u.hora)) ?? 0) < (cupos.get(u.hora) ?? 0));
}

function ocupar(ocupacion: Map<string, number>, u: Ubicacion): void {
  for (const dia of u.dias) añadir(ocupacion, claveDeHora(dia, u.hora));
}

/** Busca dónde poner a un alumno: primero al azar (hasta 40 intentos) y, si todo está lleno, recorriendo todas las posibilidades. */
function ubicar(
  rng: Aleatorio,
  ocupacion: Map<string, number>,
  cupos: Map<number, number>,
  nivelFijo: Nivel | null,
  horaFija: number | null,
  diaObligatorio: number | null,
): Ubicacion | null {
  const opcionesDeDia = (dia: number | null) => {
    if (dia !== null) return opcionesConDia(dia);
    const todas: { valor: { plan: number; dias: readonly number[] }; peso: number }[] = [];
    PATRONES_DE_DIAS.forEach((patrones, plan) => {
      for (const dias of patrones)
        todas.push({ valor: { plan, dias }, peso: (PESO_DE_PLANES[plan] ?? 1) / patrones.length });
    });
    return todas;
  };
  const opciones = opcionesDeDia(diaObligatorio);
  for (let intento = 0; intento < 40; intento += 1) {
    const nivel =
      nivelFijo ??
      elegirConPeso(rng, [
        { valor: 'BASICO', peso: 30 },
        { valor: 'INTERMEDIO', peso: 40 },
        { valor: 'AVANZADO', peso: 30 },
      ]);
    const hora = horaFija ?? horaAlAzar(rng);
    const { plan, dias } = elegirConPeso(rng, opciones);
    const candidata: Ubicacion = { nivel, plan, dias, hora };
    if (cabe(ocupacion, cupos, candidata)) return candidata;
  }
  const niveles = nivelFijo ? [nivelFijo] : NIVELES;
  const horas = horaFija ? [horaFija] : HORAS_DE_CLASE;
  for (const hora of horas) {
    for (const nivel of niveles) {
      for (const { valor } of opciones) {
        const candidata: Ubicacion = { nivel, plan: valor.plan, dias: valor.dias, hora };
        if (cabe(ocupacion, cupos, candidata)) return candidata;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Academias
// ---------------------------------------------------------------------------------------------------------------------------------

function personal(
  semilla: number,
  indiceDeAcademia: number,
  entrenadores: number,
  dnisUsados: Set<string>,
): PersonalGenerado {
  const rng = rngDe(semilla, 'personal', indiceDeAcademia);
  const persona = (): PersonaGenerada => ({ dni: dniNuevo(rng, dnisUsados), ...nombreCompleto(rng, indiceDeAcademia) });
  return {
    admin: persona(),
    secretarias: [persona(), persona()],
    entrenadores: Array.from({ length: entrenadores }, persona),
  };
}

function generarAcademia(
  p: ParametrosDeSiembra,
  indice: number,
  cantidadDeAlumnos: number,
  franja: FranjaPico | null,
  alumnosDeCarga1: readonly { readonly dni: string }[] | null,
): AcademiaGenerada {
  const { semilla } = p;
  const entrenadores = cantidadDeEntrenadores(cantidadDeAlumnos);
  const dnisUsados = new Set<string>();
  const equipo = personal(semilla, indice, entrenadores, dnisUsados);
  const clases = armarClases(entrenadores);
  const cupos = armarCupos(semilla, indice, cantidadDeAlumnos, franja);
  const cupoDeHora = new Map(cupos.map((fila) => [fila.hora, fila.cupo]));
  const ocupacion = new Map<string, number>();
  const { anio: anioActual } = momentoEnLima(p.ahora);

  const vigentes = Math.round(cantidadDeAlumnos * 0.85);
  const vencidos = Math.round(cantidadDeAlumnos * 0.1);
  const picoK = franja ? Math.min(alumnosEnFranjaPico(cantidadDeAlumnos), vigentes) : 0;

  // El 5 % de los alumnos de carga-2 comparte DNI con alumnos de carga-1 (criterio 18, D-28): los índices de carga-1 se eligen al azar y sin repetir.
  const compartidos = new Map<number, number>();
  if (indice === 1 && alumnosDeCarga1) {
    const rngCompartidos = rngDe(semilla, 'dni-compartido');
    const cuantos = Math.min(Math.round(cantidadDeAlumnos * 0.05), alumnosDeCarga1.length);
    const candidatos = barajar(
      rngCompartidos,
      Array.from({ length: alumnosDeCarga1.length }, (_, i) => i),
    ).slice(0, cuantos);
    const propios = barajar(
      rngCompartidos,
      Array.from({ length: cantidadDeAlumnos }, (_, i) => i),
    ).slice(0, cuantos);
    propios.forEach((propio, posicion) => compartidos.set(propio, candidatos[posicion] as number));
  }
  // Primero los DNIs compartidos (reservan su lugar en `dnisUsados`), para que ningún DNI propio los repita dentro de la academia.
  const dniCompartido = new Map<number, string>();
  for (const [propio, deCarga1] of compartidos) {
    const dni = alumnosDeCarga1?.[deCarga1]?.dni;
    if (dni !== undefined && !dnisUsados.has(dni)) {
      dnisUsados.add(dni);
      dniCompartido.set(propio, dni);
    }
  }

  // Los alumnos de la franja pico primero: ocupan su hora antes que nadie y por eso nunca pasan el cupo (criterio 15).
  const niveles = NIVELES;
  const alumnos: AlumnoGenerado[] = [];
  for (let i = 0; i < cantidadDeAlumnos; i += 1) {
    const rng = rngDe(semilla, 'alumno', indice, i);
    const enFranjaPico = i < picoK;
    const situacion: AlumnoGenerado['situacion'] =
      i < vigentes ? 'VIGENTE' : i < vigentes + vencidos ? 'VENCIDO' : 'PENDIENTE';
    const ubicacion = ubicar(
      rng,
      ocupacion,
      cupoDeHora,
      enFranjaPico ? (niveles[i % niveles.length] as Nivel) : null,
      enFranjaPico && franja ? franja.hora : null,
      enFranjaPico && franja ? franja.diaSemana : null,
    );
    if (!ubicacion) {
      throw new ErrorDeCapacidad(
        `La academia ${indice + 1} no tiene lugar en su horario para ${cantidadDeAlumnos} alumnos: baja --alumnos o sube --academias.`,
      );
    }
    ocupar(ocupacion, ubicacion);
    const dni = dniCompartido.get(i) ?? dniNuevo(rng, dnisUsados);
    const { nombres, apellidos } = nombreCompleto(rng, indice);
    const nacimiento = fechaDeNacimiento(rng, anioActual);
    const mesesDeHistoria =
      p.mesesDeHistoria === 0
        ? 0
        : situacion !== 'VIGENTE'
          ? entero(rng, 1, p.mesesDeHistoria)
          : rng() < 0.6
            ? p.mesesDeHistoria
            : entero(rng, 1, p.mesesDeHistoria);
    const paterno = apellidos.split(' ')[0] ?? 'Alvarado';
    const apoderado =
      nacimiento.edad < 18
        ? {
            dni: dniNuevo(rng, dnisUsados),
            nombres: elegir(rng, [...NOMBRES_DE_VARON, ...NOMBRES_DE_MUJER]),
            apellidos: `${paterno} ${elegir(rng, apellidosMaternosDe(indice))}`,
            telefono: telefonoInventado(rng),
            parentesco: elegir(rng, ['PADRE', 'MADRE', 'OTRO_APODERADO'] as const),
          }
        : null;
    alumnos.push({
      indice: i,
      dni,
      nombres,
      apellidos,
      fechaNacimiento: nacimiento.fecha,
      telefono: telefonoInventado(rng),
      correo: `${sinTildes(nombres)}.${sinTildes(paterno)}${i + 1}@carga.test`,
      nivel: ubicacion.nivel,
      plan: ubicacion.plan,
      dias: ubicacion.dias,
      hora: ubicacion.hora,
      situacion,
      enFranjaPico,
      mesesDeHistoria,
      debeCambiarClave: rng() < 0.1,
      dniCompartidoCon: dniCompartido.has(i) ? (compartidos.get(i) ?? null) : null,
      apoderado,
    });
  }

  return {
    indice,
    nombreCorto: `carga-${indice + 1}`,
    nombre: `Academia de carga ${indice + 1}`,
    apellidosMaternos: apellidosMaternosDe(indice),
    personal: equipo,
    clases,
    cupos,
    alumnos,
  };
}

/** Arma toda la siembra en memoria. Lanza `ErrorDeCapacidad` si el horario no alcanza y `Error` si los parámetros no valen. */
export function generarSiembra(p: ParametrosDeSiembra): SiembraGenerada {
  const problemas = problemasDeParametros(p);
  if (problemas.length > 0) throw new Error(problemas.join(' '));
  const franja = franjaPicoDe(p.ahora);
  const momento = momentoEnLima(p.ahora);
  const reparto = repartirAlumnos(p.alumnos, p.academias);
  const academias: AcademiaGenerada[] = [];
  reparto.forEach((cantidad, indice) => {
    academias.push(generarAcademia(p, indice, cantidad, franja, indice === 1 ? (academias[0]?.alumnos ?? null) : null));
  });
  return {
    parametros: p,
    franjaPico: franja,
    mesActual: { anio: momento.anio, mes: momento.mes },
    hoy: momento.fecha,
    academias,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Asistencias de un mes (criterio 14)
// ---------------------------------------------------------------------------------------------------------------------------------

export interface ClaseDelMes {
  readonly fecha: string;
  readonly diaSemana: number;
  /** Si el alumno llegó. Si no, es una falta. */
  readonly asistio: boolean;
  /** Los minutos de llegada después del inicio de la clase (solo si asistió). */
  readonly minutosDeLlegada: number;
}

/** El alumno llega puntual (hasta 10 minutos) o tarde (D-11). */
export const TOLERANCIA_DE_PUNTUALIDAD_MINUTOS = 10;

/**
 * Las clases de un mes de un alumno: cada fecha del mes cuyo día de la semana está en `dias`, hasta `clasesTotales`; el alumno llega a
 * alrededor del 80 % (criterio 14). Con `antesDe`, solo las fechas anteriores (el mes en curso: hoy y los días que faltan no tienen
 * asistencia ni falta). Con `dejarUna`, el alumno conserva al menos una clase sin usar (los de la franja pico deben poder escanear hoy).
 */
export function clasesDelMes(
  semilla: number,
  indiceDeAcademia: number,
  alumno: Pick<AlumnoGenerado, 'indice' | 'dias'>,
  mes: MesDelCalendario,
  opciones: { readonly clasesTotales: number; readonly antesDe?: string; readonly dejarUna?: boolean },
): ClaseDelMes[] {
  const rng = rngDe(semilla, 'asistencia', indiceDeAcademia, alumno.indice, mes.anio, mes.mes);
  const clases: ClaseDelMes[] = [];
  for (let dia = 1; dia <= diasDelMes(mes) && clases.length < opciones.clasesTotales; dia += 1) {
    const diaSemana = diaIso(mes.anio, mes.mes, dia);
    if (!alumno.dias.includes(diaSemana)) continue;
    const fecha = textoDeFecha(mes.anio, mes.mes, dia);
    if (opciones.antesDe !== undefined && fecha >= opciones.antesDe) break;
    const asistio = rng() < 0.8;
    const tarde = rng() < 0.15;
    const minutosDeLlegada = asistio
      ? tarde
        ? entero(rng, TOLERANCIA_DE_PUNTUALIDAD_MINUTOS + 1, 40)
        : entero(rng, 0, TOLERANCIA_DE_PUNTUALIDAD_MINUTOS)
      : 0;
    clases.push({ fecha, diaSemana, asistio, minutosDeLlegada });
  }
  if (opciones.dejarUna && clases.filter((clase) => clase.asistio).length >= opciones.clasesTotales) {
    for (let i = clases.length - 1; i >= 0; i -= 1) {
      const clase = clases[i];
      if (clase?.asistio) {
        clases[i] = { ...clase, asistio: false, minutosDeLlegada: 0 };
        break;
      }
    }
  }
  return clases;
}

/** Las fechas de pago de una mensualidad: el día del cobro cae entre 3 días antes y 4 después del primero del mes (renovaciones de fin e inicio de mes). */
export function diaDeCobro(
  semilla: number,
  indiceDeAcademia: number,
  indiceDeAlumno: number,
  mes: MesDelCalendario,
  limites: { readonly desde: string; readonly hasta: string },
): string {
  const rng = rngDe(semilla, 'cobro', indiceDeAcademia, indiceDeAlumno, mes.anio, mes.mes);
  const candidatos: string[] = [];
  for (let desplazamiento = -3; desplazamiento <= 4; desplazamiento += 1) {
    const fecha = new Date(Date.UTC(mes.anio, mes.mes - 1, 1 + desplazamiento));
    if (fecha.getUTCDay() === 0) continue;
    const texto = textoDeFecha(fecha.getUTCFullYear(), fecha.getUTCMonth() + 1, fecha.getUTCDate());
    if (texto >= limites.desde && texto <= limites.hasta) candidatos.push(texto);
  }
  if (candidatos.length === 0) throw new Error('No hay un día hábil para el cobro dentro de los límites.');
  return elegir(rng, candidatos);
}
