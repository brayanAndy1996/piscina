// spec: 034-reportes-asistencia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { NOVIEMBRE, OCTUBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, codigoDe, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import {
  AHORA_034,
  comprobarR5,
  exigirRutasDe034a,
  instantanea034,
  R5,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';

// Criterio 8 (crítico, RNF-05, D-14): R5 es de un solo alumno. `alumnoId` es obligatorio. Uno que no es UUID, que no existe, que es de B o que es de un `CLIENTE` responde el mismo 404 `NO_ENCONTRADO` de la 009b
// (`alumnoNoEncontrado`), sin leer su asistencia ni decir por qué. Con AL1 y AL2 de A en la misma clase y los mismos días, R5 de AL1 no trae ningún registro, cifra ni nombre de AL2, en JSON ni en los archivos; cambiar solo el
// `alumnoId` cambia a la persona, nunca mezcla las dos.
// Criterio 19 (obligatoria, la parte de quien se puede consultar): un alumno `INACTIVO` o `ALUMNO_VENCIDO` se puede consultar (su historia sigue).
// Lecturas elegidas: (1) «el mismo 404» se mide comparando estado, código y cuerpo (sin nada que dependa del id pedido) entre los cuatro casos; (2) AL1 y AL2 comparten c1 el 02/11 (AL1 puntual a las 18:04 y AL2 tarde a las 18:20)
// y AL2 cubre su falta del 09/11 con un registro posterior de las 18:30: esas horas y ese motivo solo pueden salir en el R5 de AL2.

describe('R5: el reporte de un solo alumno (criterios 8 y 19)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let cliente: { alumnoId: string; dni: string };
  let inactivo: { alumnoId: string; dni: string };
  let vencido: { alumnoId: string; dni: string };

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
    cliente = await sembrarAlumno(
      { e },
      {
        estado: 'CLIENTE',
        nombres: 'Clienta',
        apellidos: 'Sinpago',
        matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }],
      },
    );
    inactivo = await sembrarAlumno(
      { e },
      {
        estado: 'INACTIVO',
        nombres: 'Inactivo',
        apellidos: 'Antiguo',
        matriculas: [
          { mes: OCTUBRE, estado: 'FINALIZADA', clasesUsadas: 3 },
          { mes: NOVIEMBRE, estado: 'FINALIZADA', clasesUsadas: 1 },
        ],
      },
    );
    vencido = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_VENCIDO',
        nombres: 'Vencida',
        apellidos: 'Deudora',
        matriculas: [{ mes: OCTUBRE, estado: 'FINALIZADA', clasesUsadas: 12 }],
      },
    );
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA_034);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const MESES = 'desde=2026-10&hasta=2026-11';
  const r5 = (alumnoId: string, cookie: string, formato?: 'xlsx' | 'pdf', consulta = MESES) =>
    ctx.http.get(rutaDe034(R5, formato, `alumnoId=${alumnoId}&${consulta}`), cookie);
  const sinGenerado = (cuerpo: Objeto | null): Objeto => {
    const copia = { ...(cuerpo as Objeto) };
    delete copia['generadoEn'];
    return copia;
  };

  it('criterio 8: `alumnoId` es obligatorio: sin él, 400 SOLICITUD_INVALIDA sin leer', async () => {
    const antes = await instantanea034(e);

    for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
      const respuesta = await ctx.http.get(rutaDe034(R5, formato, MESES), cookies.admin);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([400, 'SOLICITUD_INVALIDA']);
    }
    expect(ctx.lecturasAbiertas()).toBe(0);
    expect(await instantanea034(e)).toEqual(antes);
  });

  it.each(['admin', 'secretaria'] as const)(
    'criterio 8: con %s, un alumnoId que no es UUID, que no existe, que es de B o que es de un CLIENTE responde el mismo 404 NO_ENCONTRADO (en JSON y en los archivos), sin escribir',
    async (quien) => {
      const antes = await instantanea034(e);
      const casos: [string, string][] = [
        ['no es un UUID', 'no-es-un-uuid'],
        ['un UUID en mayúsculas que no existe', randomUUID().toUpperCase()],
        ['no existe', randomUUID()],
        ['es de B', (s.B.alumnos['BL1'] as { id: string }).id],
        ['es de un CLIENTE', cliente.alumnoId],
      ];

      const respuestas = [];
      for (const [nombre, id] of casos) {
        for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
          const respuesta = await r5(id, cookies[quien], formato);
          expect(
            [respuesta.status, codigoDe(respuesta)],
            `${nombre} (${formato ?? 'json'}): ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([404, 'NO_ENCONTRADO']);
          expect(respuesta.cacheControl, nombre).toBe('no-store');
          expect(respuesta.headers.get('content-disposition'), nombre).toBeNull();
          respuestas.push(respuesta);
        }
      }
      const cuerpos = new Set(respuestas.map((r) => JSON.stringify(r.body)));
      expect(cuerpos.size, 'el mismo cuerpo del 404 en los cinco casos: no dice por qué').toBe(1);
      const texto = respuestas.map((r) => r.texto).join('\n');
      expect(texto, 'ni el id ni el DNI').not.toContain(cliente.alumnoId);
      expect(texto).not.toContain(cliente.dni);
      expect(await instantanea034(e)).toEqual(antes);
    },
  );

  it('criterio 8: AL1 y AL2, de la misma clase y los mismos días, no se mezclan: R5 de AL1 no trae ningún registro, cifra ni nombre de AL2, y R5 de AL2 es el suyo', async () => {
    const al1 = s.A.alumnos['AL1']!;
    const al2 = s.A.alumnos['AL2']!;

    const de1 = await r5(al1.id, cookies.admin);
    const de2 = await r5(al2.id, cookies.admin);

    expect(de1.status, de1.texto.slice(0, 300)).toBe(200);
    expect(de2.status, de2.texto.slice(0, 300)).toBe(200);
    comprobarR5(de1.body as Objeto, s.A, 'AL1', '2026-10', '2026-11', 'R5 de AL1');
    comprobarR5(de2.body as Objeto, s.A, 'AL2', '2026-10', '2026-11', 'R5 de AL2');
    expect(sinGenerado(de1.body)).not.toEqual(sinGenerado(de2.body));
    for (const huella of [al2.nombres, al2.apellidos, al2.id, al2.dni, '18:20', '18:30', '18:25'])
      expect(de1.texto, `algo de AL2 («${huella}») en R5 de AL1`).not.toContain(huella);
    for (const huella of [al1.nombres, al1.apellidos, al1.id, al1.dni, '18:04', '18:02', '18:03', '10:05'])
      expect(de2.texto, `algo de AL1 («${huella}») en R5 de AL2`).not.toContain(huella);
    for (const otro of ['AL3', 'AL4', 'AL5', 'AL6', 'AL7', 'AL8']) {
      const a = s.A.alumnos[otro]!;
      for (const huella of [a.nombres, a.apellidos, a.id, a.dni]) {
        expect(de1.texto, `${otro} en R5 de AL1`).not.toContain(huella);
        expect(de2.texto, `${otro} en R5 de AL2`).not.toContain(huella);
      }
    }
  });

  it('criterio 8: la clase particular de AL1 (05/11) no sale en su R5, y lo de la recuperación del cierre y del otro horario sale marcado en su alumno', async () => {
    const al1 = s.A.alumnos['AL1']!;

    const respuesta = await r5(al1.id, cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const noviembre = (respuesta.body?.['meses'] as Objeto[]).find((m) => m['mes'] === '2026-11') as Objeto;
    const registros = noviembre['registros'] as Objeto[];
    expect(
      registros.map((r) => r['fecha']),
      'AL1 en noviembre: 02/11, 04/11, 07/11 (recuperación del cierre) y 09/11; la particular del 05/11 no va',
    ).toEqual(['2026-11-02', '2026-11-04', '2026-11-07', '2026-11-09']);
    const recuperacion = registros.find((r) => r['fecha'] === '2026-11-07') as Objeto;
    expect(recuperacion['recuperacion'], 'marca de recuperación de cierre (009b)').toBeDefined();
  });

  it('criterio 8: en los archivos de R5 de AL1 tampoco hay nada de AL2 (nombres, DNI, id, horas), y cambiar solo el alumnoId cambia a la persona', async () => {
    const al1 = s.A.alumnos['AL1']!;
    const al2 = s.A.alumnos['AL2']!;

    for (const formato of ['xlsx', 'pdf'] as const) {
      const de1 = await r5(al1.id, cookies.admin, formato);
      const de2 = await r5(al2.id, cookies.admin, formato);

      expect(de1.status, `${formato}: ${de1.texto.slice(0, 200)}`).toBe(200);
      const texto1 =
        formato === 'xlsx' ? textoDelLibro(await leerExcel(de1.cuerpo)) : extraerTextoPdf(de1.cuerpo).texto;
      const texto2 =
        formato === 'xlsx' ? textoDelLibro(await leerExcel(de2.cuerpo)) : extraerTextoPdf(de2.cuerpo).texto;
      for (const huella of [al2.nombres, al2.apellidos, al2.dni, al2.id, '18:20', '18:30'])
        expect(texto1, `${formato}: AL2 («${huella}») en el archivo de AL1`).not.toContain(huella);
      for (const huella of [al1.nombres, al1.apellidos, al1.dni, al1.id])
        expect(texto2, `${formato}: AL1 («${huella}») en el archivo de AL2`).not.toContain(huella);
      expect(texto1, `${formato}: el archivo de AL1 dice su nombre`).toContain(al1.apellidos);
      expect(texto2, `${formato}: el archivo de AL2 dice su nombre`).toContain(al2.apellidos);
    }
  });

  it('criterio 19: un alumno INACTIVO o ALUMNO_VENCIDO se puede consultar: su historia sigue (200 con su estado)', async () => {
    const delInactivo = await r5(inactivo.alumnoId, cookies.admin);
    const delVencido = await r5(vencido.alumnoId, cookies.secretaria);

    expect(delInactivo.status, delInactivo.texto.slice(0, 300)).toBe(200);
    expect((delInactivo.body?.['alumno'] as Objeto)['estado']).toBe('INACTIVO');
    expect(delVencido.status, delVencido.texto.slice(0, 300)).toBe(200);
    expect((delVencido.body?.['alumno'] as Objeto)['estado']).toBe('ALUMNO_VENCIDO');
  });

  it('criterio 8: con el rol de entrenador o de alumno ni siquiera con el id de un alumno propio se lee R5 (403 SIN_PERMISO), y el alumno AL1 con su cuenta tampoco', async () => {
    const al1 = s.A.alumnos['AL1']!;

    for (const cookie of [cookies.entrenador, cookies.alumno]) {
      const respuesta = await r5(al1.id, cookie);
      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
    }
    expect(ctx.lecturasAbiertas()).toBe(0);
  });
});
