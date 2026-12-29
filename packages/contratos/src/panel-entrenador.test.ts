import { describe, expect, it } from 'vitest';
import {
  alumnoDeMiClaseSchema,
  buscarMisAlumnosSchema,
  claseDeMiHorarioSchema,
  fichaDelEntrenadorSchema,
  fichaDelPersonalSchema,
  fichaMedicaDelEntrenadorSchema,
  fichaMedicaVisibleSchema,
  miHorarioSchema,
  resultadoDeMisAlumnosSchema,
  tieneAvisoMedico,
} from './index';

// Spec 012, criterios 13 y 22 (pruebas obligatorias): el aviso médico y los contratos del panel del entrenador.

const ID_1 = '5b5c1b0e-0d39-4c43-9d9a-0b3f7f4a6a11';
const ID_2 = '6c6d2c1f-1e4a-4d54-8eab-1c408f5b7b22';
const ID_3 = '7d7e3d20-2f5b-4e65-9fbc-2d519a6c8c33';

const alumnoDeLaClase = {
  id: ID_1,
  nombres: 'Ana',
  apellidos: 'Prueba',
  edad: 12,
  nivel: 'AVANZADO',
  avisoMedico: true,
};

const claseDelHorario = {
  id: ID_2,
  nivel: 'AVANZADO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  inscritos: 1,
  alumnos: [alumnoDeLaClase],
};

const fichaMedica = {
  tipoSangre: 'O_NEGATIVO',
  alergias: 'polen',
  enfermedades: null,
  medicamentos: null,
  seguro: null,
  contactoEmergencia: { nombre: 'Rosa Prueba', telefono: '987654321' },
};

const fichaMedicaDelEntrenador = { alergias: 'polen', enfermedades: null, medicamentos: null };

const fichaDelEntrenador = {
  hoy: '2026-11-15',
  mesesDeAsistencia: ['2026-11', '2026-10'],
  alumno: { id: ID_1, nombres: 'Ana', apellidos: 'Prueba', edad: 12, nivel: 'AVANZADO', foto: null },
  fichaMedica: fichaMedicaDelEntrenador,
  apoderado: { nombres: 'Rosa', apellidos: 'Prueba' },
  clases: [{ id: ID_2, nivel: 'AVANZADO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
};

const fichaDelPersonal = {
  alumno: {
    id: ID_1,
    dni: '12345678',
    nombres: 'Ana',
    apellidos: 'Prueba',
    fechaNacimiento: '2013-08-17',
    edad: 13,
    esMenor: true,
    telefono: '987654321',
    correo: null,
    direccion: null,
    gradoColegio: 'SECUNDARIA_4',
    nivel: 'AVANZADO',
    estado: 'ALUMNO_ACTIVO',
  },
  fichaMedica,
  apoderado: {
    nombres: 'Rosa',
    apellidos: 'Prueba',
    dni: '87654321',
    parentesco: 'MADRE',
    telefono: '987654321',
    correo: 'rosa@ejemplo.invalid',
  },
};

describe('criterio 13: tieneAvisoMedico', () => {
  it.each([
    ['alergias', { alergias: 'polen' }],
    ['enfermedades', { enfermedades: 'asma' }],
    ['medicamentos', { medicamentos: 'inhalador' }],
    ['con un solo carácter visible', { alergias: 'x' }],
    ['texto con espacios alrededor', { medicamentos: '  inhalador  ' }],
  ])('es true con %s', (_nombre, ficha) => {
    expect(tieneAvisoMedico(ficha)).toBe(true);
  });

  it.each([
    ['sin ficha (null)', null],
    ['sin ficha (undefined)', undefined],
    ['los tres en null', { alergias: null, enfermedades: null, medicamentos: null }],
    ['los tres ausentes', {}],
    ['vacíos', { alergias: '', enfermedades: '', medicamentos: '' }],
    ['solo espacios', { alergias: '   ', enfermedades: ' ', medicamentos: '\t\n' }],
    ['solo caracteres invisibles', { alergias: 'ㅤㅤ', enfermedades: '⠀', medicamentos: '​ ­᠎' }],
    [
      'solo tipo de sangre, seguro y contacto de emergencia',
      { tipoSangre: 'A_POSITIVO', seguro: 'Seguro', contactoEmergencia: { nombre: 'X' } },
    ],
  ])('es false con %s', (_nombre, ficha) => {
    expect(tieneAvisoMedico(ficha as never)).toBe(false);
  });
});

describe('criterio 22: los esquemas del panel del entrenador son estrictos', () => {
  it('aceptan las respuestas completas', () => {
    expect(alumnoDeMiClaseSchema.safeParse(alumnoDeLaClase).success).toBe(true);
    expect(claseDeMiHorarioSchema.safeParse(claseDelHorario).success).toBe(true);
    expect(
      miHorarioSchema.safeParse({ hoy: '2026-11-15', diaSemanaHoy: 7, mes: '2026-11', clases: [claseDelHorario] })
        .success,
    ).toBe(true);
    expect(miHorarioSchema.safeParse({ hoy: '2026-11-15', diaSemanaHoy: 7, mes: '2026-11', clases: [] }).success).toBe(
      true,
    );
    expect(fichaMedicaVisibleSchema.safeParse(fichaMedica).success).toBe(true);
    expect(fichaMedicaDelEntrenadorSchema.safeParse(fichaMedicaDelEntrenador).success).toBe(true);
    expect(fichaDelEntrenadorSchema.safeParse(fichaDelEntrenador).success).toBe(true);
    expect(fichaDelPersonalSchema.safeParse(fichaDelPersonal).success).toBe(true);
  });

  it('aceptan la ficha de un adulto sin apoderado ni ficha médica, y la foto como texto', () => {
    const adulto = {
      ...fichaDelEntrenador,
      fichaMedica: null,
      apoderado: null,
      alumno: { ...fichaDelEntrenador.alumno, foto: 'data:image/jpeg;base64,AAAA' },
    };
    expect(fichaDelEntrenadorSchema.safeParse(adulto).success).toBe(true);
    expect(fichaDelPersonalSchema.safeParse({ ...fichaDelPersonal, fichaMedica: null, apoderado: null }).success).toBe(
      true,
    );
  });

  it.each([
    ['dni en un alumno de la lista', () => alumnoDeMiClaseSchema.safeParse({ ...alumnoDeLaClase, dni: '12345678' })],
    [
      'la ficha médica en un alumno de la lista',
      () => alumnoDeMiClaseSchema.safeParse({ ...alumnoDeLaClase, fichaMedica }),
    ],
    ['el aforo en una clase del horario', () => claseDeMiHorarioSchema.safeParse({ ...claseDelHorario, aforo: 20 })],
    [
      'una clave de más en el horario',
      () =>
        miHorarioSchema.safeParse({
          hoy: '2026-11-15',
          diaSemanaHoy: 7,
          mes: '2026-11',
          clases: [],
          entrenadorId: ID_3,
        }),
    ],
    [
      'dni dentro de alumno de la ficha del entrenador',
      () =>
        fichaDelEntrenadorSchema.safeParse({
          ...fichaDelEntrenador,
          alumno: { ...fichaDelEntrenador.alumno, dni: '12345678' },
        }),
    ],
    [
      'fechaNacimiento dentro de alumno de la ficha del entrenador',
      () =>
        fichaDelEntrenadorSchema.safeParse({
          ...fichaDelEntrenador,
          alumno: { ...fichaDelEntrenador.alumno, fechaNacimiento: '2013-08-17' },
        }),
    ],
    [
      'correo dentro del apoderado de la ficha del entrenador',
      () =>
        fichaDelEntrenadorSchema.safeParse({
          ...fichaDelEntrenador,
          apoderado: { ...fichaDelEntrenador.apoderado, correo: 'rosa@ejemplo.invalid' },
        }),
    ],
    [
      'dni dentro del apoderado de la ficha del entrenador',
      () =>
        fichaDelEntrenadorSchema.safeParse({
          ...fichaDelEntrenador,
          apoderado: { ...fichaDelEntrenador.apoderado, dni: '87654321' },
        }),
    ],
    [
      'el teléfono o el parentesco del apoderado en la ficha del entrenador (041a)',
      () =>
        fichaDelEntrenadorSchema.safeParse({
          ...fichaDelEntrenador,
          apoderado: { ...fichaDelEntrenador.apoderado, telefono: '987654321' },
        }),
    ],
    [
      'el tipo de sangre en la ficha médica del entrenador (041a)',
      () => fichaMedicaDelEntrenadorSchema.safeParse({ ...fichaMedicaDelEntrenador, tipoSangre: 'O_NEGATIVO' }),
    ],
    [
      'la marca de menor de edad en la ficha del entrenador (041a)',
      () =>
        fichaDelEntrenadorSchema.safeParse({
          ...fichaDelEntrenador,
          alumno: { ...fichaDelEntrenador.alumno, esMenor: true },
        }),
    ],
    [
      'una clave de más en la clase de la ficha',
      () =>
        fichaDelEntrenadorSchema.safeParse({
          ...fichaDelEntrenador,
          clases: [{ ...fichaDelEntrenador.clases[0], entrenadorId: ID_3 }],
        }),
    ],
    [
      'una clave de más en la ficha médica',
      () => fichaMedicaVisibleSchema.safeParse({ ...fichaMedica, creadoEn: 'x' }),
    ],
    [
      'una clave de más en el contacto de emergencia',
      () =>
        fichaMedicaVisibleSchema.safeParse({
          ...fichaMedica,
          contactoEmergencia: { ...fichaMedica.contactoEmergencia, correo: 'x' },
        }),
    ],
    [
      'consentimientos en la ficha del personal',
      () => fichaDelPersonalSchema.safeParse({ ...fichaDelPersonal, consentimientos: [] }),
    ],
    [
      'qrToken en el alumno de la ficha del personal',
      () =>
        fichaDelPersonalSchema.safeParse({ ...fichaDelPersonal, alumno: { ...fichaDelPersonal.alumno, qrToken: 'x' } }),
    ],
    [
      'fotoClave en el alumno de la ficha del personal',
      () =>
        fichaDelPersonalSchema.safeParse({
          ...fichaDelPersonal,
          alumno: { ...fichaDelPersonal.alumno, fotoClave: 'x' },
        }),
    ],
  ])('rechazan %s', (_nombre, validar) => {
    expect(validar().success).toBe(false);
  });

  it('rechazan valores fuera de rango: día 8, hora que no es HH:MM y edad negativa', () => {
    expect(miHorarioSchema.safeParse({ hoy: '2026-11-15', diaSemanaHoy: 8, mes: '2026-11', clases: [] }).success).toBe(
      false,
    );
    expect(claseDeMiHorarioSchema.safeParse({ ...claseDelHorario, horaInicio: '8:00' }).success).toBe(false);
    expect(alumnoDeMiClaseSchema.safeParse({ ...alumnoDeLaClase, edad: -1 }).success).toBe(false);
    expect(
      fichaDelPersonalSchema.safeParse({
        ...fichaDelPersonal,
        apoderado: { ...fichaDelPersonal.apoderado, parentesco: 'TIO' },
      }).success,
    ).toBe(false);
  });
});

describe('041a, criterios 6 y 7: el buscador de alumnos del entrenador', () => {
  it.each(['ana', 'de ana', 'a e ana', '  Pérez   Ana  ', 'a'.repeat(60), '%%%'])('acepta «%s»', (texto) => {
    expect(buscarMisAlumnosSchema.safeParse({ texto }).success).toBe(true);
  });

  it.each(['', '  ', 'an', '  an  ', 'a e i', 'de la', 'a'.repeat(61), 'a\u0301\u0301 de'])('rechaza «%s»', (texto) => {
    expect(buscarMisAlumnosSchema.safeParse({ texto }).success).toBe(false);
  });

  it('no acepta páginas, límite ni otra clave, y la respuesta no tiene total', () => {
    expect(buscarMisAlumnosSchema.safeParse({ texto: 'ana', pagina: 2 }).success).toBe(false);
    expect(buscarMisAlumnosSchema.safeParse({}).success).toBe(false);
    expect(resultadoDeMisAlumnosSchema.safeParse({ alumnos: [], hayMas: false }).success).toBe(true);
    expect(resultadoDeMisAlumnosSchema.safeParse({ alumnos: [], hayMas: false, total: 0 }).success).toBe(false);
  });
});
