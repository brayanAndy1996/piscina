// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 37; D-43 punto 9, aprobada por Bryan el 22/12/2026): las filas de R11 son días y horas, sin entrenadores.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import { AHORA_034, clavesDe, UUID } from '../../utilidades/reportes-034';
import {
  CLAVES_DE_FILA_R10,
  CLAVES_DE_FILA_R13,
  CLAVES_DE_FILA_R11,
  CLAVES_DE_CIERRE_R15,
  CLAVES_DE_PAGO_R10,
  CLAVES_R10,
  CLAVES_R11,
  CLAVES_R13,
  CLAVES_R15,
  consultaDe034b,
  exigirRutasDe034b,
  R10,
  R11,
  R13,
  R15,
  REPORTES_034B,
  type ReporteDe034b,
  rutaDe034b,
  sembrar034b,
  sembrarSensibles034b,
  type Sembrado034b,
} from '../../utilidades/reportes-034b';

// Criterio 9 (crítico, RNF-05, Ley 29733, D-35) para R10, R11, R13 y R15: sin datos sensibles. Las respuestas cumplen su esquema estricto (sección «Contrato»). De un alumno o cliente solo llevan nombres y apellidos; de una persona del
// personal, nombres y apellidos. No llevan DNI, fecha de nacimiento, edad, sexo, correo, teléfono, dirección, colegio, foto, datos médicos ni el «aviso médico», datos del apoderado, contacto de emergencia, IP, token del QR ni de
// seguimiento, ni el motivo de un registro posterior de asistencia. Valen también para los archivos (criterio 33: nada sensible ni ids internos en Excel y PDF).
// Lecturas elegidas: (1) se siembran textos únicos (teléfono, correo, dirección, foto, apoderado, ficha médica y contacto de emergencia) de las personas que aparecen en los reportes, y los comprobantes y el número de operación del pago
// en verificación de una clase particular, y se buscan en las respuestas y en los archivos; (2) las claves prohibidas se buscan por nombre exacto en cada objeto del JSON (no incluyen `motivo`, `registradoPor`, `detalle` ni
// `anulacion`, que son parte del contrato de R13 y R15, ni `claseId` o `entrenadorId`, que el `filtros` de la cabecera puede repetir); (3) los DNI del personal y de las personas no pueden aparecer en ninguna respuesta ni archivo (ni «15/01/2000», la fecha de nacimiento sembrada, ni el teléfono sembrado);
// (4) R10 solo lleva del pago su método, su estado y su monto; R11 y R15 no llevan a ninguna persona fuera del personal; (5) los motivos que sí son del reporte (habilitaciones, ajustes, otro horario, cierres) no se prohíben.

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
  'usuarioId',
  'academiaId',
  'alumnoId',
  'matriculaId',
  'pagoId',
  'numeroOperacion',
  'comprobante',
  'comprobanteClave',
  'motivoRechazo',
  'motivoCancelacion',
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

describe('R10, R11, R13 y R15 no llevan datos personales sensibles (criterio 9)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let prohibidos: string[];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    await sembrarSensibles034b(e, s);
    cookies = cookiesDePagos(e, AHORA_034);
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
    exigirRutasDe034b(ctx.app);
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const lectores = () =>
    [
      ['administrador de A', () => cookies.admin],
      ['administrador de B', () => cookies.adminB],
    ] as const;
  const alumnosDeA = (): string[] =>
    Object.values(s.base.A.alumnos).flatMap((a) => [a.nombres, a.apellidos, a.id, ...Object.values(a.matriculas)]);

  it('la premisa: los textos sembrados (datos de contacto, médicos, del apoderado, del pago y motivos) existen en la base', () => {
    expect(s.A.secretos.length).toBeGreaterThan(40);
    expect(s.B.secretos.length).toBeGreaterThan(20);
    expect(s.A.secretos).toContain('MOTIVO-POSTERIOR-RESERVADO-A1');
    expect(s.A.secretos).toContain('ENFERMEDAD-UNICA-1');
    expect(s.A.secretos).toContain('MOTIVO-CANCELACION-PARTICULAR-A1');
  });

  it.each(REPORTES_034B)(
    'criterio 9: «%s» (JSON) no lleva ninguna clave ni dato prohibido, para los dos administradores',
    async (reporte) => {
      for (const [nombre, cookieDe] of lectores()) {
        const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consultaDe034b(reporte)), cookieDe());

        expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        const claves = todasLasClaves(respuesta.body);
        for (const prohibida of CLAVES_PROHIBIDAS)
          expect(claves.has(prohibida), `${nombre}: la clave «${prohibida}» en ${reporte}`).toBe(false);
        for (const texto of prohibidos)
          expect(respuesta.texto, `${nombre}: «${texto}» en ${reporte}`).not.toContain(texto);
      }
    },
  );

  it('criterio 9: cada nivel de cada respuesta lleva exactamente las claves de su esquema estricto (nada de más)', async () => {
    const claves: Record<ReporteDe034b, string[]> = {
      [R10]: CLAVES_R10,
      [R11]: CLAVES_R11,
      [R13]: CLAVES_R13,
      [R15]: CLAVES_R15,
    };
    for (const reporte of REPORTES_034B) {
      const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consultaDe034b(reporte)), cookies.admin);

      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      expect(clavesDe(respuesta.body), reporte).toEqual(claves[reporte]);
    }
    const r10 = (await ctx.http.get(rutaDe034b(R10, undefined, consultaDe034b(R10)), cookies.admin)).body as Objeto;
    for (const fila of r10['clases'] as Objeto[]) {
      expect(clavesDe(fila), 'R10: una clase').toEqual(CLAVES_DE_FILA_R10);
      expect(clavesDe(fila['alumno']), 'R10: el alumno, solo nombres y apellidos').toEqual(['apellidos', 'nombres']);
      expect(clavesDe(fila['entrenador']), 'R10: el entrenador').toEqual(['apellidos', 'nombres']);
      if (fila['pago'] !== null)
        expect(clavesDe(fila['pago']), 'R10: del pago solo método, estado y monto').toEqual(CLAVES_DE_PAGO_R10);
    }
    const r11 = (await ctx.http.get(rutaDe034b(R11), cookies.admin)).body as Objeto;
    for (const fila of r11['horas'] as Objeto[]) {
      expect(clavesDe(fila), 'R11: un día y una hora, sin personas').toEqual(CLAVES_DE_FILA_R11);
    }
    const r13 = (await ctx.http.get(rutaDe034b(R13, undefined, consultaDe034b(R13)), cookies.admin)).body as Objeto;
    for (const fila of r13['excepciones'] as Objeto[]) {
      expect(clavesDe(fila), 'R13: una excepción').toEqual(CLAVES_DE_FILA_R13);
      expect(clavesDe(fila['alumno']), 'R13: el alumno, solo nombres y apellidos').toEqual(['apellidos', 'nombres']);
      expect(clavesDe(fila['registradoPor']), 'R13: quien la hizo, solo nombres y apellidos').toEqual([
        'apellidos',
        'nombres',
      ]);
    }
    const r15 = (await ctx.http.get(rutaDe034b(R15, undefined, consultaDe034b(R15)), cookies.admin)).body as Objeto;
    for (const cierre of r15['cierres'] as Objeto[]) {
      expect(clavesDe(cierre), 'R15: un cierre').toEqual(CLAVES_DE_CIERRE_R15);
      for (const clase of cierre['clases'] as Objeto[])
        expect(clavesDe(clase), 'R15: una clase afectada, con la cantidad de alumnos y sin sus nombres').toEqual([
          'alumnosAfectados',
          'clase',
          'entrenador',
          'recuperacion',
        ]);
    }
  });

  it('criterio 9: R11 y R15 no llevan a ningún alumno ni cliente: ni nombres, ni apellidos, ni id, ni de matrícula', async () => {
    const deA = [...alumnosDeA(), ...s.A.particulares.flatMap((p) => [p.alumno.nombres, p.alumno.apellidos])];
    for (const reporte of [R11, R15] as const) {
      const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consultaDe034b(reporte)), cookies.admin);

      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      for (const huella of deA) expect(respuesta.texto, `${reporte}: «${huella}»`).not.toContain(huella);
    }
  });

  it('criterio 9: R10 no lleva el número de operación, el comprobante ni el motivo de la cancelación del pago o de la clase (solo método, estado y monto)', async () => {
    const respuesta = await ctx.http.get(rutaDe034b(R10, undefined, consultaDe034b(R10)), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const pendientes = (respuesta.body?.['clases'] as Objeto[]).filter(
      (c) => (c['pago'] as Objeto | null)?.['estado'] === 'PENDIENTE_VERIFICACION',
    );
    expect(pendientes.length, 'premisa: hay una clase con el Yape en verificación').toBeGreaterThan(0);
    expect(respuesta.texto).not.toContain('MOTIVO-CANCELACION-PARTICULAR');
    expect(respuesta.texto).not.toMatch(UUID);
  });

  it('criterio 9: R13 no lleva registros posteriores de asistencia ni su motivo (P6), aunque AL2 y otros alumnos tengan uno', async () => {
    const respuesta = await ctx.http.get(rutaDe034b(R13, undefined, consultaDe034b(R13)), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.texto).not.toContain('MOTIVO-POSTERIOR');
    const tipos = new Set((respuesta.body?.['excepciones'] as Objeto[]).map((x) => x['tipo']));
    expect([...tipos].sort(), 'solo las cuatro excepciones de la sección 10').toEqual(
      ['AJUSTE_MONTO', 'FUERA_HORARIO', 'RECUPERABLE', 'RECUPERACION'].sort(),
    );
  });

  it.each(REPORTES_034B)(
    'criterio 9: los archivos (Excel y PDF) de «%s» no llevan ningún dato prohibido, ningún id interno ni el DNI de nadie',
    async (reporte) => {
      for (const [nombre, cookieDe] of lectores()) {
        for (const formato of ['xlsx', 'pdf'] as const) {
          const respuesta = await ctx.http.get(rutaDe034b(reporte, formato, consultaDe034b(reporte)), cookieDe());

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
