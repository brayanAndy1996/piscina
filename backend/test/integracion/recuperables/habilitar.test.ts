// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 045b (spec 045-clases-extra, criterio 27 y «Pruebas protegidas existentes que cambian»; P-1 y D-43 punto 15, aprobada por Bryan el 26/12/2026): la fecha límite llega como mucho al último día del mes en curso (M), ya no al de M+1. Cambian `hasta` y las fechas de ese borde; lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_RECUPERABLES_ANULADAS,
  ACCION_RECUPERABLES_HABILITADAS,
  AHORA_018,
  type AlumnoDeRecuperables,
  camposConError,
  CLAVES_DE_LA_CLASE_RECUPERABLE,
  CLAVES_DEL_AUTORIZADOR,
  codigoDe,
  contarAuditoriaDeRecuperables,
  cuerpoHabilitacion,
  habilitacionDe,
  habilitarApi,
  habilitacionesDe,
  instantaneaSinHabilitaciones,
  leerHabilitaciones,
  type OpcionesDeAlumnoDeRecuperables,
  OCTUBRE,
  prepararEscenarioDe018a,
  rechazoDeRecuperables,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterios 5 y 9 (críticos, HU-35, RN-23, RN-24, RN-22, 11.4, DR-1 a DR-3). `POST /api/alumnos/{id}/clases-recuperables` con `habilitarRecuperablesSchema` (estricto: `cantidad` entero de 1 a 50, `fechaLimite` `AAAA-MM-DD`, `motivo` de 3 a 200 visibles, `claveIdempotencia`; si no, 400 `SOLICITUD_INVALIDA` con el campo) responde 201 con `{ claseRecuperable }`. En una transacción: el actor vigente → el alumno con `FOR UPDATE` (404) → la clave (misma clave y mismo pedido, 200 con la misma habilitación sin escribir; otro pedido, 409 `CLAVE_YA_USADA`) → «ahora» → la matrícula de M−1 con `FOR SHARE` →
// en este orden: alumno `INACTIVO` (409 `ALUMNO_INACTIVO`); 409 `SIN_CLASES_NO_USADAS` con `detalles.motivo` `SIN_MATRICULA`, `MES_NO_CERRADO` o `TODAS_USADAS`; ya hay una `VIGENTE` de esa matrícula (409 `YA_HABILITADAS` con `detalles.claseRecuperable`); `cantidad` mayor que las no usadas (409 `CANTIDAD_MAYOR_QUE_NO_USADAS` con `detalles.noUsadas`); `fechaLimite` anterior a hoy o posterior al último día de M (045b; antes, M+1) (409 `FECHA_LIMITE_NO_PERMITIDA` con `detalles: { desde, hasta }`); si no, inserta `VIGENTE` con `usadas` 0. No toca matrículas, asistencias, faltas, cupos, pagos ni caja. Auditoría
// (criterio 9): en la misma transacción, con la IP y sin DNI, `CLASES_RECUPERABLES_HABILITADAS` (entidad `clase_recuperable`, `datosDespues` con alumno, mes de origen, no usadas, cantidad, fecha límite) con el `motivo`; un 200 de reintento o un rechazo no audita.
// Lecturas estrictas elegidas: (1) el reloj va en el miércoles 9/12/2026 a las 10:00 de Lima (M−1 es noviembre de 2026; hoy y la fecha límite mínima es `2026-12-09`, la máxima `2026-12-31`) y la sesión del administrador se firma para ese instante; (2) la habilitación se guarda con `autorizado_en` igual a «ahora»; (3) `mesOrigen` es `AAAA-MM` (como `mesSchema` de la 005 y `?mes=` de la 009b), `hoy`, `fechaLimite`, `desde` y `hasta` son `AAAA-MM-DD`; (4) los nombres de las claves de `datosDespues` no los fija la spec: se buscan
// por su significado (la clave que contiene `alumno`, `mes`, `noUsadas`/`no_usadas`, `cantidad` y `fecha`); (5) las fechas de «Lima» de este archivo no dependen de la hora del día; (6) el 200 de un reintento repite la misma habilitación (la respuesta de la primera vez, salvo nada), también con el alumno ya inactivo, porque la clave se decide antes que el resto; (7) una 409 o 400 no escribe ni audita; (8) cada caso arma sus propios alumnos.

const NUEVE_DIC = '2026-12-09';
const PRIMER_MES_PERMITIDO = NUEVE_DIC;
const ULTIMO_DIA_DE_M = '2026-12-31';

describe('habilitar clases recuperables (criterios 5 y 9)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let cookies: ReturnType<typeof sesionesEn>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    cookies = sesionesEn(ctx, esc, AHORA_018);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const alumno = (opciones: OpcionesDeAlumnoDeRecuperables = {}): Promise<AlumnoDeRecuperables> =>
    sembrarAlumnoDeRecuperables(esc, opciones);
  const habilitar = (a: Pick<AlumnoDeRecuperables, 'alumnoId'>, sobre: Objeto = {}, cookie = cookies.admin) =>
    habilitarApi(ctx, cookie, a.alumnoId, cuerpoHabilitacion(sobre));
  const auditoria = () => leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_HABILITADAS);

  describe('el caso que sale bien', () => {
    it('responde 201 con { claseRecuperable } con las claves exactas y los valores pedidos, y guarda la fila con el actor, «ahora» y la clave', async () => {
      const a = await alumno();
      const clave = randomUUID();

      const respuesta = await habilitar(a, {
        cantidad: 3,
        fechaLimite: '2026-12-20',
        motivo: 'Viaje por trabajo',
        claveIdempotencia: clave,
      });

      expect(Object.keys(respuesta.body ?? {})).toEqual(['claseRecuperable']);
      const habilitacion = habilitacionDe(respuesta, 201);
      expect(Object.keys(habilitacion).sort()).toEqual(CLAVES_DE_LA_CLASE_RECUPERABLE);
      expect(Object.keys(habilitacion.autorizadoPor).sort()).toEqual(CLAVES_DEL_AUTORIZADOR);
      expect(habilitacion).toMatchObject({
        mesOrigen: '2026-11',
        cantidad: 3,
        usadas: 0,
        disponibles: 3,
        fechaLimite: '2026-12-20',
        motivo: 'Viaje por trabajo',
        estadoVisible: 'VIGENTE',
        autorizadoPor: { nombres: esc.e.adminA.nombres, apellidos: esc.e.adminA.apellidos },
        anulacion: null,
      });
      expect(new Date(habilitacion.autorizadoEn).toISOString()).toBe(AHORA_018.toISOString());
      expect(respuesta.texto).not.toContain(a.dni);
      const [fila, ...resto] = await habilitacionesDe(A(), a.alumnoId);
      expect(resto).toEqual([]);
      expect(fila).toMatchObject({
        id: habilitacion.id,
        academia_id: A(),
        matricula_origen_id: a.matriculaId,
        cantidad: 3,
        usadas: 0,
        fecha_limite: '2026-12-20',
        motivo: 'Viaje por trabajo',
        estado: 'VIGENTE',
        autorizado_por: esc.e.adminA.id,
        anulado_por: null,
        anulado_en: null,
        motivo_anulacion: null,
        clave_idempotencia: clave,
      });
      expect(fila?.autorizado_en.toISOString()).toBe(AHORA_018.toISOString());
    });

    it('acepta todas las no usadas (4) y de una en una (1), y no toca matrículas, asistencias, faltas, cupos, pagos ni caja', async () => {
      const todas = await alumno();
      const una = await alumno();
      const antes = await instantaneaSinHabilitaciones(esc);

      const r4 = await habilitar(todas, { cantidad: 4 });
      const r1 = await habilitar(una, { cantidad: 1 });

      expect(habilitacionDe(r4, 201)).toMatchObject({ cantidad: 4, disponibles: 4 });
      expect(habilitacionDe(r1, 201)).toMatchObject({ cantidad: 1, disponibles: 1 });
      expect(await instantaneaSinHabilitaciones(esc)).toBe(antes);
    });

    it('con una matrícula proporcional (7 clases, 3 usadas) las no usadas son 4: 4 se acepta y 5 responde CANTIDAD_MAYOR_QUE_NO_USADAS con noUsadas 4', async () => {
      const a = await alumno({ clasesTotales: 7, clasesUsadas: 3 });
      const b = await alumno({ clasesTotales: 7, clasesUsadas: 3 });

      const mayor = await habilitar(a, { cantidad: 5 });
      const justo = await habilitar(b, { cantidad: 4 });

      expect(rechazoDeRecuperables(mayor, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(4);
      expect(habilitacionDe(justo, 201).cantidad).toBe(4);
    });

    it('el máximo de 50 clases se acepta con una matrícula de 50 no usadas, y con una de 60 la cantidad 51 responde 400', async () => {
      const cincuenta = await alumno({ clasesTotales: 50, clasesUsadas: 0 });
      const sesenta = await alumno({ clasesTotales: 60, clasesUsadas: 0 });

      const bien = await habilitar(cincuenta, { cantidad: 50 });
      const mal = await habilitar(sesenta, { cantidad: 51 });

      expect(habilitacionDe(bien, 201).cantidad).toBe(50);
      expect([mal.status, codigoDe(mal)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(mal)).toContain('cantidad');
    });

    it.each([
      ['un alumno vencido (no renovó)', 'ALUMNO_VENCIDO'],
      ['un alumno activo (con matrícula del mes en curso)', 'ALUMNO_ACTIVO'],
    ] as const)('se puede habilitar a %s', async (_nombre, estado) => {
      const a = await alumno({ estado });

      const respuesta = await habilitar(a);

      expect(habilitacionDe(respuesta, 201).estadoVisible).toBe('VIGENTE');
    });

    it('habilita sobre la matrícula del mes anterior y no sobre la de otro mes: la de octubre (M−2) no cuenta', async () => {
      const soloOctubre = await alumno({ mes: OCTUBRE });

      const respuesta = await habilitar(soloOctubre);

      expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('SIN_MATRICULA');
      expect(await habilitacionesDe(A(), soloOctubre.alumnoId)).toEqual([]);
    });

    it('un motivo corto pero visible ("Gripe") se guarda tal cual', async () => {
      const a = await alumno();

      const respuesta = await habilitar(a, { motivo: 'Gripe' });

      expect(habilitacionDe(respuesta, 201).motivo).toBe('Gripe');
    });
  });

  describe('los 409 y su orden', () => {
    const sinEscribir = async (a: AlumnoDeRecuperables, respuesta: Awaited<ReturnType<typeof habilitar>>) => {
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(409);
      expect(await habilitacionesDe(A(), a.alumnoId)).toEqual([]);
      expect(await auditoria()).toEqual([]);
    };

    it('un alumno INACTIVO responde 409 ALUMNO_INACTIVO, antes que cualquier otra regla (sin matrícula, cantidad de más y fecha fuera de rango)', async () => {
      const conOrigen = await alumno({ estado: 'INACTIVO' });
      const sinOrigen = await alumno({ estado: 'INACTIVO', sinMatricula: true });

      for (const [a, sobre] of [
        [conOrigen, {}],
        [conOrigen, { cantidad: 9, fechaLimite: '2030-01-01' }],
        [sinOrigen, {}],
      ] as const) {
        const respuesta = await habilitar(a, sobre);
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
          409,
          'ALUMNO_INACTIVO',
        ]);
      }
      expect(await habilitacionesDe(A(), conOrigen.alumnoId)).toEqual([]);
      expect(await auditoria()).toEqual([]);
    });

    it('sin matrícula de M−1 (no tiene ninguna, o la de noviembre está CANCELADA), responde SIN_CLASES_NO_USADAS con motivo SIN_MATRICULA', async () => {
      const ninguna = await alumno({ sinMatricula: true });
      const cancelada = await alumno({ estadoMatricula: 'CANCELADA' });

      for (const a of [ninguna, cancelada]) {
        const respuesta = await habilitar(a);

        expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('SIN_MATRICULA');
        await sinEscribir(a, respuesta);
      }
    });

    it('con la matrícula de noviembre todavía VIGENTE (la tarea del cierre de mes no corrió), responde SIN_CLASES_NO_USADAS con motivo MES_NO_CERRADO', async () => {
      const a = await alumno({ estadoMatricula: 'VIGENTE' });

      const respuesta = await habilitar(a);

      expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('MES_NO_CERRADO');
      await sinEscribir(a, respuesta);
    });

    it('con todas las clases usadas (no usadas 0), responde SIN_CLASES_NO_USADAS con motivo TODAS_USADAS, antes que la cantidad y la fecha', async () => {
      const a = await alumno({ clasesTotales: 12, clasesUsadas: 12 });

      for (const sobre of [{}, { cantidad: 5, fechaLimite: '2030-01-01' }]) {
        const respuesta = await habilitar(a, sobre);

        expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('TODAS_USADAS');
      }
      expect(await habilitacionesDe(A(), a.alumnoId)).toEqual([]);
    });

    it('si ya hay una habilitación VIGENTE de esa matrícula, responde YA_HABILITADAS con detalles.claseRecuperable (la existente), antes que la cantidad y la fecha', async () => {
      const a = await alumno();
      const primera = habilitacionDe(await habilitar(a, { cantidad: 2 }), 201);

      for (const sobre of [{}, { cantidad: 5, fechaLimite: '2030-01-01' }]) {
        const respuesta = await habilitar(a, sobre);

        const detalles = rechazoDeRecuperables(respuesta, 'YA_HABILITADAS');
        expect(detalles['claseRecuperable']).toEqual(primera);
      }
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
      expect(await auditoria()).toHaveLength(1);
    });

    it('una cantidad mayor que las no usadas responde CANTIDAD_MAYOR_QUE_NO_USADAS con noUsadas, antes que la fecha', async () => {
      const a = await alumno();

      for (const sobre of [{ cantidad: 5 }, { cantidad: 5, fechaLimite: '2030-01-01' }]) {
        const respuesta = await habilitar(a, sobre);

        expect(rechazoDeRecuperables(respuesta, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(4);
      }
      expect(await habilitacionesDe(A(), a.alumnoId)).toEqual([]);
      expect(await auditoria()).toEqual([]);
    });

    it.each([
      ['el día anterior a hoy', '2026-12-08'],
      ['un año atrás', '2025-12-09'],
      ['el día posterior al último día de M', '2027-01-01'],
      ['el último día de M+1, que ya no vale', '2027-01-31'],
      ['mucho después', '2030-01-01'],
    ])(
      'una fecha límite %s (%s) responde FECHA_LIMITE_NO_PERMITIDA con detalles desde y hasta',
      async (_nombre, fecha) => {
        const a = await alumno();

        const respuesta = await habilitar(a, { fechaLimite: fecha });

        const detalles = rechazoDeRecuperables(respuesta, 'FECHA_LIMITE_NO_PERMITIDA');
        expect(detalles).toEqual({ desde: PRIMER_MES_PERMITIDO, hasta: ULTIMO_DIA_DE_M });
        await sinEscribir(a, respuesta);
      },
    );

    it.each([
      ['hoy', NUEVE_DIC],
      ['el 30/12 (penúltimo día de M)', '2026-12-30'],
      ['el último día de M', ULTIMO_DIA_DE_M],
    ])('una fecha límite en %s (%s) se acepta', async (_nombre, fecha) => {
      const a = await alumno();

      const respuesta = await habilitar(a, { fechaLimite: fecha });

      expect(habilitacionDe(respuesta, 201).fechaLimite).toBe(fecha);
    });
  });

  describe('el cuerpo inválido responde 400 SOLICITUD_INVALIDA con el campo', () => {
    it.each([
      ['cantidad 0', { cantidad: 0 }, ['cantidad']],
      ['cantidad 51', { cantidad: 51 }, ['cantidad']],
      ['cantidad negativa', { cantidad: -1 }, ['cantidad']],
      ['cantidad decimal', { cantidad: 1.5 }, ['cantidad']],
      ['cantidad como texto', { cantidad: '2' }, ['cantidad']],
      ['cantidad nula', { cantidad: null }, ['cantidad']],
      ['sin cantidad', { cantidad: undefined }, ['cantidad']],
      ['fecha límite con otro formato', { fechaLimite: '31/12/2026' }, ['fechaLimite']],
      ['fecha límite imposible', { fechaLimite: '2026-02-30' }, ['fechaLimite']],
      ['fecha límite con mes 13', { fechaLimite: '2026-13-01' }, ['fechaLimite']],
      ['fecha límite con hora', { fechaLimite: '2026-12-31T10:00:00Z' }, ['fechaLimite']],
      ['sin fecha límite', { fechaLimite: undefined }, ['fechaLimite']],
      ['motivo de 2 caracteres', { motivo: 'ab' }, ['motivo']],
      ['motivo de 201 caracteres', { motivo: 'a'.repeat(201) }, ['motivo']],
      ['motivo de solo espacios', { motivo: '      ' }, ['motivo']],
      ['motivo numérico', { motivo: 123 }, ['motivo']],
      ['sin motivo', { motivo: undefined }, ['motivo']],
      ['clave que no es un UUID', { claveIdempotencia: 'abc' }, ['claveIdempotencia']],
      ['sin clave', { claveIdempotencia: undefined }, ['claveIdempotencia']],
      ['un campo de más (estado)', { estado: 'VIGENTE' }, []],
      ['un campo de más (usadas)', { usadas: 1 }, []],
      ['un campo de más (matriculaOrigenId)', { matriculaOrigenId: randomUUID() }, []],
    ] as [string, Objeto, string[]][])('%s', async (_nombre, sobre, campos) => {
      const a = await alumno();
      const antes = await instantaneaSinHabilitaciones(esc);

      const respuesta = await habilitar(a, sobre);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      if (campos.length > 0) {
        expect(
          camposConError(respuesta).some((campo) => campos.includes(campo)),
          `se esperaba un error en ${campos.join(' o ')}: ${respuesta.texto.slice(0, 300)}`,
        ).toBe(true);
      }
      expect(await leerHabilitaciones(A())).toEqual([]);
      expect(await auditoria()).toEqual([]);
      expect(await instantaneaSinHabilitaciones(esc)).toBe(antes);
    });

    it('un cuerpo que no es un objeto (una lista, un texto) responde 400 SOLICITUD_INVALIDA', async () => {
      const a = await alumno();

      for (const cuerpo of [[], 'texto', 42, null]) {
        const respuesta = await habilitarApi(ctx, cookies.admin, a.alumnoId, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await leerHabilitaciones(A())).toEqual([]);
    });
  });

  describe('idempotencia: la misma clave', () => {
    it('la misma clave con el mismo pedido responde 200 con la misma habilitación, sin escribir ni auditar de nuevo', async () => {
      const a = await alumno();
      const cuerpo = cuerpoHabilitacion({ cantidad: 2, fechaLimite: '2026-12-20', motivo: 'Viaje por trabajo' });
      const primera = await habilitarApi(ctx, cookies.admin, a.alumnoId, cuerpo);
      const antes = await leerHabilitaciones(A());
      const auditadas = await auditoria();

      const repetida = await habilitarApi(ctx, cookies.admin, a.alumnoId, { ...cuerpo });

      expect(habilitacionDe(repetida, 200)).toEqual(habilitacionDe(primera, 201));
      expect(await leerHabilitaciones(A())).toEqual(antes);
      expect(await auditoria()).toHaveLength(auditadas.length);
      expect(auditadas).toHaveLength(1);
    });

    it.each([
      ['otra cantidad', { cantidad: 1 }],
      ['otra fecha límite', { fechaLimite: '2026-12-21' }],
      ['otro motivo', { motivo: 'Otro motivo distinto' }],
    ] as [string, Objeto][])(
      'la misma clave con otro pedido (%s) responde 409 CLAVE_YA_USADA y no escribe ni audita',
      async (_nombre, sobre) => {
        const a = await alumno();
        const clave = randomUUID();
        const original = {
          claveIdempotencia: clave,
          cantidad: 2,
          fechaLimite: '2026-12-20',
          motivo: 'Motivo original',
        };
        habilitacionDe(await habilitar(a, original), 201);
        const antes = await leerHabilitaciones(A());

        const respuesta = await habilitar(a, { ...original, ...sobre });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
        expect(await leerHabilitaciones(A())).toEqual(antes);
        expect(await auditoria()).toHaveLength(1);
      },
    );

    it('la clave de la habilitación de un alumno, usada para otro alumno, responde 409 CLAVE_YA_USADA', async () => {
      const a = await alumno();
      const b = await alumno();
      const clave = randomUUID();
      habilitacionDe(await habilitar(a, { claveIdempotencia: clave }), 201);

      const respuesta = await habilitar(b, { claveIdempotencia: clave });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await habilitacionesDe(A(), b.alumnoId)).toEqual([]);
    });

    it('la clave se decide antes que el resto: repetida, con el alumno ya inactivo o con YA_HABILITADAS de por medio, responde 200 (el mismo pedido)', async () => {
      const a = await alumno();
      const clave = randomUUID();
      const primera = habilitacionDe(await habilitar(a, { claveIdempotencia: clave }), 201);

      const conYaHabilitadas = await habilitar(a, { claveIdempotencia: clave });
      await cambiarAlumno(A(), a.alumnoId, { estado: 'INACTIVO' });
      const conInactivo = await habilitar(a, { claveIdempotencia: clave });

      expect(habilitacionDe(conYaHabilitadas, 200)).toEqual(primera);
      expect(habilitacionDe(conInactivo, 200)).toEqual(primera);
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
    });
  });

  describe('auditoría (criterio 9)', () => {
    it('una habilitación deja una fila CLASES_RECUPERABLES_HABILITADAS con la entidad, el actor, la IP, el motivo y los datos, sin DNI', async () => {
      const a = await alumno();
      const respuesta = await habilitar(
        a,
        { cantidad: 3, fechaLimite: '2026-12-20', motivo: 'Viaje por trabajo' },
        cookies.admin2,
      );

      const habilitacion = habilitacionDe(respuesta, 201);
      const filas = await auditoria();
      expect(filas).toHaveLength(1);
      const [fila] = filas;
      expect(fila).toMatchObject({
        entidad: 'clase_recuperable',
        entidad_id: habilitacion.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA2.id,
        motivo: 'Viaje por trabajo',
      });
      expect(fila?.ip).toMatch(IP_RE);
      const despues = (fila?.datos_despues ?? {}) as Objeto;
      const valorDe = (patron: RegExp): unknown => Object.entries(despues).find(([clave]) => patron.test(clave))?.[1];
      expect(valorDe(/alumno/i), 'el alumno').toBe(a.alumnoId);
      expect(JSON.stringify(valorDe(/mes/i) ?? null), 'el mes de origen').toMatch(/2026.*11|11.*2026/);
      expect(valorDe(/no_?usadas/i), 'las no usadas').toBe(4);
      expect(valorDe(/cantidad/i), 'la cantidad').toBe(3);
      expect(String(valorDe(/fecha/i)), 'la fecha límite').toContain('2026-12-20');
      expect(JSON.stringify(fila)).not.toContain(a.dni);
      expect(JSON.stringify(fila)).not.toContain(esc.e.adminA2.dni);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_ANULADAS)).toEqual([]);
    });

    it('un reintento (200) y un rechazo (409 y 400) no auditan', async () => {
      const a = await alumno();
      const b = await alumno({ clasesTotales: 12, clasesUsadas: 12 });
      const cuerpo = cuerpoHabilitacion();
      const primera = await habilitarApi(ctx, cookies.admin, a.alumnoId, cuerpo);
      habilitacionDe(primera, 201);

      const reintento = await habilitarApi(ctx, cookies.admin, a.alumnoId, { ...cuerpo });
      const rechazada409 = await habilitar(b);
      const rechazada400 = await habilitar(a, { cantidad: 0 });

      expect(reintento.status).toBe(200);
      expect(rechazada409.status).toBe(409);
      expect(rechazada400.status).toBe(400);
      expect(await auditoria()).toHaveLength(1);
      expect(await contarAuditoriaDeRecuperables(A())).toBe(1);
    });

    it('habilitar de nuevo tras una anulación se acepta (la ANULADA no cuenta como YA_HABILITADAS) y audita solo la habilitación nueva', async () => {
      const a = await alumno();
      const vieja = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: a.matriculaId,
        estado: 'ANULADA',
      });

      const nueva = habilitacionDe(await habilitar(a), 201);

      expect(nueva.id).not.toBe(vieja.id);
      expect((await habilitacionesDe(A(), a.alumnoId)).map((h) => h.estado)).toEqual(['ANULADA', 'VIGENTE']);
      expect(await auditoria()).toHaveLength(1);
    });
  });
});
