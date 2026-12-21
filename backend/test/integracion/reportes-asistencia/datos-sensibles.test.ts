// spec: 034-reportes-asistencia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import {
  AHORA_034,
  clavesDe,
  CLAVES_DE_ALUMNO_R5,
  CLAVES_DE_ALUMNO_R7,
  CLAVES_DE_CLASE_034,
  CLAVES_DE_PERSONA_034,
  CLAVES_OPCIONES_034,
  consultaDe034,
  exigirRutasDe034a,
  OPCIONES_034,
  R4,
  R5,
  R7,
  REPORTES_034A,
  type ReporteDe034a,
  rutaDe034,
  sembrar034,
  sembrarSensibles034,
  type Sembrado034,
  UUID,
} from '../../utilidades/reportes-034';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 9 (crítico, RNF-05, Ley 29733, D-35): sin datos sensibles. Las respuestas cumplen su esquema estricto. De un alumno o cliente solo llevan nombres y apellidos (y en R5, su nivel y estado); de una persona del personal,
// nombres y apellidos. No llevan DNI, fecha de nacimiento, edad, sexo, correo, teléfono, dirección, colegio, foto, datos médicos ni el «aviso médico», datos del apoderado, contacto de emergencia, IP, token del QR ni de seguimiento,
// ni el motivo de un registro posterior de asistencia. Valen también para los archivos (criterio 33: nada sensible ni ids internos en Excel y PDF).
// Lecturas elegidas: (1) se siembran textos únicos (teléfono, correo, dirección, foto, apoderado, ficha médica, contacto de emergencia, motivo de un ajuste y el motivo del registro posterior de AL2) y se buscan en las respuestas y en
// los archivos; (2) las claves prohibidas se buscan por nombre exacto en cada objeto del JSON, sin tocar `alumnoId` de R7 (que el contrato pide para enlazar a la ficha) ni `id` de las clases (criterio 15); (3) los DNI del personal
// y de los alumnos no pueden aparecer en ninguna respuesta ni archivo (ni «15/01/2000», la fecha de nacimiento sembrada, ni el teléfono sembrado).

const CLAVES_PROHIBIDAS = [
  'dni',
  'fechaNacimiento',
  'edad',
  'sexo',
  'correo',
  'telefono',
  'direccion',
  'colegio',
  'gradoColegio',
  'foto',
  'fotoClave',
  'avisoMedico',
  'fichaMedica',
  'enfermedades',
  'alergias',
  'medicamentos',
  'seguro',
  'tipoSangre',
  'apoderado',
  'contactoEmergencia',
  'contacto',
  'ip',
  'ipOrigen',
  'qrToken',
  'qr_token',
  'token',
  'tokenSeguimiento',
  'motivo',
  'registradoPor',
  'usuarioId',
  'academiaId',
  'montoAjustado',
  'motivoAjuste',
];

/** Todas las claves de todos los objetos de un JSON. */
function todasLasClaves(valor: unknown, claves: Set<string> = new Set()): Set<string> {
  if (Array.isArray(valor)) for (const x of valor) todasLasClaves(x, claves);
  else if (valor !== null && typeof valor === 'object')
    for (const [clave, x] of Object.entries(valor)) {
      claves.add(clave);
      todasLasClaves(x, claves);
    }
  return claves;
}

describe('R4, R5, R7 y las opciones no llevan datos personales sensibles (criterio 9)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let cookieE2: string;
  let prohibidos: string[];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    await sembrarSensibles034(e, s);
    cookies = cookiesDePagos(e, AHORA_034);
    cookieE2 = cookieDeUsuario(s.entrenador2, AHORA_034);
    prohibidos = [
      ...s.A.secretos,
      ...s.B.secretos,
      '987654321',
      '2000-01-15',
      '15/01/2000',
      e.A.id,
      e.B.id,
      'MOTIVO-POSTERIOR',
    ];
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const consulta = (reporte: ReporteDe034a) => consultaDe034(reporte, s.A.alumnos['AL1']!.id);
  const lectores = () =>
    [
      ['administrador', cookies.admin],
      ['secretaria', cookies.secretaria],
      ['entrenador', cookies.entrenador],
      ['segundo entrenador', cookieE2],
    ] as const;

  it('la premisa: los textos sembrados (datos de contacto, médicos, del apoderado y motivos) existen en la base', () => {
    expect(s.A.secretos.length).toBeGreaterThan(30);
    expect(s.A.secretos).toContain('MOTIVO-POSTERIOR-RESERVADO-A1');
    expect(s.A.secretos).toContain('ENFERMEDAD-UNICA-1');
  });

  it.each(REPORTES_034A)(
    'criterio 9: «%s» (JSON) no lleva ninguna clave ni dato prohibido, para cada lector que puede verlo',
    async (reporte) => {
      for (const [nombre, cookie] of lectores()) {
        const respuesta = await ctx.http.get(rutaDe034(reporte, undefined, consulta(reporte)), cookie);
        if (respuesta.status === 403) continue;

        expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        const claves = todasLasClaves(respuesta.body);
        for (const prohibida of CLAVES_PROHIBIDAS)
          expect(claves.has(prohibida), `${nombre}: la clave «${prohibida}» en ${reporte}`).toBe(false);
        for (const texto of prohibidos)
          expect(respuesta.texto, `${nombre}: «${texto}» en ${reporte}`).not.toContain(texto);
      }
    },
  );

  it('criterio 9: R4 (JSON) no lleva a ningún alumno: ni nombres, ni apellidos, ni id', async () => {
    for (const [nombre, cookie] of lectores()) {
      const respuesta = await ctx.http.get(rutaDe034(R4, undefined, consulta(R4)), cookie);

      for (const alumno of Object.values(s.A.alumnos))
        for (const huella of [alumno.nombres, alumno.apellidos, alumno.id])
          expect(respuesta.texto, `${nombre}: el alumno «${huella}» en R4`).not.toContain(huella);
    }
  });

  it('criterio 9: R5 lleva del alumno solo nombres, apellidos, nivel y estado; sus registros solo las claves de la 009b (sin motivo ni quién registró)', async () => {
    const respuesta = await ctx.http.get(rutaDe034(R5, undefined, consulta(R5)), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(clavesDe(respuesta.body?.['alumno'])).toEqual(CLAVES_DE_ALUMNO_R5);
    const registros = (respuesta.body?.['meses'] as Objeto[]).flatMap((m) => m['registros'] as Objeto[]);
    expect(registros.length).toBeGreaterThan(0);
    for (const registro of registros) {
      const claves = clavesDe(registro);
      for (const prohibida of ['motivo', 'registradoPor', 'usuarioId', 'dni', 'ip'])
        expect(claves).not.toContain(prohibida);
      expect(clavesDe(registro['clase']), 'de la clase solo las horas').toEqual(['horaFin', 'horaInicio']);
    }
    const posterior = registros.find((r) => r['registroPosterior'] === true);
    expect(posterior, 'el registro posterior de AL2 no es de AL1').toBeUndefined();
    const deAl2 = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${s.A.alumnos['AL2']!.id}&desde=2026-10&hasta=2026-11`),
      cookies.admin,
    );
    const delPosterior = (deAl2.body?.['meses'] as Objeto[])
      .flatMap((m) => m['registros'] as Objeto[])
      .find((r) => r['registroPosterior'] === true);
    expect(delPosterior, 'R5 de AL2 marca el registro posterior').toBeDefined();
    expect(deAl2.texto, 'sin el motivo del registro posterior').not.toContain('MOTIVO-POSTERIOR');
  });

  it('criterio 9: R7 lleva de cada alumno solo alumnoId (para enlazar a su ficha), nombres, apellidos, nivel, estado y su mensualidad; sin montos', async () => {
    const respuesta = await ctx.http.get(rutaDe034(R7, undefined, consulta(R7)), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const alumnos = respuesta.body?.['alumnos'] as Objeto[];
    expect(alumnos.length).toBeGreaterThan(0);
    for (const alumno of alumnos) {
      expect(clavesDe(alumno)).toEqual(CLAVES_DE_ALUMNO_R7);
      expect(alumno['alumnoId']).toMatch(UUID);
    }
    const claves = todasLasClaves(respuesta.body);
    for (const monto of ['monto', 'montoCalculado', 'precio', 'precioPlan', 'deuda', 'montoAdeudado', 'total'])
      expect(claves.has(monto), `un monto («${monto}») en R7`).toBe(false);
  });

  it('criterio 9: las opciones llevan de una persona solo nombres y apellidos (y su id), de una clase su día, horas, nivel y entrenador, y nada de alumnos ni DNI', async () => {
    for (const [nombre, cookie] of lectores()) {
      const respuesta = await ctx.http.get(rutaDe034(OPCIONES_034), cookie);

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      expect(clavesDe(respuesta.body), nombre).toEqual(CLAVES_OPCIONES_034);
      for (const clase of respuesta.body?.['clases'] as Objeto[]) {
        expect(clavesDe(clase), nombre).toEqual([...CLAVES_DE_CLASE_034, 'activa', 'entrenador'].sort());
        expect(clavesDe(clase['entrenador']), nombre).toEqual(CLAVES_DE_PERSONA_034);
      }
      for (const entrenador of respuesta.body?.['entrenadores'] as Objeto[])
        expect(clavesDe(entrenador), nombre).toEqual(['apellidos', 'id', 'nombres']);
      for (const texto of prohibidos) expect(respuesta.texto, `${nombre}: «${texto}»`).not.toContain(texto);
      for (const alumno of Object.values(s.A.alumnos)) expect(respuesta.texto).not.toContain(alumno.apellidos);
    }
  });

  it.each(REPORTES_034A)(
    'criterio 9: los archivos (Excel y PDF) de «%s» no llevan ningún dato prohibido, ningún id interno ni el DNI de nadie',
    async (reporte) => {
      for (const [nombre, cookie] of lectores()) {
        for (const formato of ['xlsx', 'pdf'] as const) {
          const respuesta = await ctx.http.get(rutaDe034(reporte, formato, consulta(reporte)), cookie);
          if (respuesta.status === 403) continue;

          expect(respuesta.status, `${nombre} ${reporte}.${formato}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          const texto =
            formato === 'xlsx'
              ? textoDelLibro(await leerExcel(respuesta.cuerpo))
              : extraerTextoPdf(respuesta.cuerpo).texto;
          for (const prohibido of prohibidos)
            expect(texto, `${nombre} ${reporte}.${formato}: «${prohibido}»`).not.toContain(prohibido);
          expect(texto, `${nombre} ${reporte}.${formato}: un id interno`).not.toMatch(UUID);
        }
      }
    },
  );
});
