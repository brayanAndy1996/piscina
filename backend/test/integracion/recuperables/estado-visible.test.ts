// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sesionesEn, instantaneaCompleta } from '../../utilidades/escenario-clases-particulares';
import { conLimiteCorto } from '../../utilidades/escenario-entrenador';
import { grabarSentencias } from '../../utilidades/escenario-panel';
import {
  AHORA_018,
  anularHabilitacionApi,
  type AlumnoDeRecuperables,
  CLAVES_DE_LA_ANULACION,
  CLAVES_DE_LA_CLASE_RECUPERABLE,
  CLAVES_DE_LA_FICHA_DE_RECUPERABLES,
  CLAVES_DEL_AUTORIZADOR,
  CLAVES_DEL_MES_ANTERIOR,
  contarAuditoriaDeRecuperables,
  cuerpoHabilitacion,
  fichaDe,
  fichaDeRecuperablesApi,
  habilitarApi,
  prepararEscenarioDe018a,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import { abrirRetenedor } from '../../utilidades/planes-clases';

// Criterio 10 (crítico, HU-35: «se pierden automáticamente»): todas las lecturas y decisiones usan las definiciones, con hoy de Lima y «ahora» del `RELOJ`: `ANULADA` si está anulada; si no, `VENCIDA` si `hoy > fecha_limite`; si no, `AGOTADA` si `usadas = cantidad`; si no, `VIGENTE`; los disponibles son `cantidad − usadas` solo con estado visible `VIGENTE` y 0 en los demás. Con `TZ=Asia/Tokyo` y `fecha_limite` 15/12/2026: a `2026-12-16T04:59:59.999Z` es `VIGENTE` con sus disponibles; a `05:00:00.000Z`, `VENCIDA` con 0 disponibles; sin escribir nada (ninguna tarea cambia filas).
// Criterio 11 (prueba obligatoria, HU-35: «se ven en el perfil del alumno»): `GET /api/alumnos/{id}/clases-recuperables` responde `{ hoy, mesAnterior, claseRecuperables }`; `mesAnterior` es `{ mes, clasesTotales, clasesUsadas, noUsadas, estado, habilitable }` de la matrícula de M−1 (o `null`), con `habilitable` verdadero si el criterio 5 la aceptaría hoy con `cantidad` 1; cada habilitación (las de los últimos 12 meses por `autorizado_en`, de la más nueva a la más vieja): `id`, `mesOrigen`, `cantidad`, `usadas`, `disponibles`, `fechaLimite`, `motivo`, `estadoVisible`, `autorizadoEn`,
// `autorizadoPor { nombres, apellidos }` y `anulacion` (`{ en, motivo }` o `null`). Sin DNI, ficha médica ni apoderado. No escribe, no bloquea y no audita.
// Lecturas estrictas elegidas: (1) «ahora» por defecto es el miércoles 9/12/2026 a las 10:00 de Lima (M−1 es noviembre); (2) `hoy`, `fechaLimite` y `autorizadoEn` son `AAAA-MM-DD` los dos primeros y un instante ISO el último, y `mes` y `mesOrigen` son `AAAA-MM`; (3) «los últimos 12 meses por `autorizado_en`» se prueba con una habilitación de hace 14 meses (fuera) y una de hace 10 meses (dentro), lejos del borde exacto; (4) `habilitable` se calcula con las reglas de la habilitación salvo la fecha límite (se evalúa «con `cantidad` 1»); un alumno `INACTIVO`, con el mes sin cerrar, sin no usadas o con una habilitación `VIGENTE` no es habilitable;
// (5) una matrícula de M−1 `CANCELADA` o ninguna dejan `mesAnterior` en `null`; (6) «no bloquea» se prueba de dos maneras: ninguna sentencia lleva `FOR UPDATE`, `FOR SHARE`, `LOCK` ni bloqueos consultivos, y con las filas del alumno, de sus matrículas y de sus habilitaciones retenidas con `FOR UPDATE` la ficha responde sin esperar; (7) la vigencia se decide con hoy de Lima: la fecha límite de hoy todavía es `VIGENTE`.

const ZONA_ORIGINAL = process.env['TZ'];
const BLOQUEOS = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b|\block\s+table\b|advisory/i;
const ESCRITURAS = /^(insert|update|delete|truncate|merge|alter|drop|create)\b/i;

describe.each(['UTC', 'Asia/Tokyo'])(
  'el estado visible y el vencimiento con el proceso en TZ=%s (criterio 10)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: EscenarioDeAsistencia;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe018a(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const cuando = (instante: string | Date) => sesionesEn(ctx, esc, new Date(instante)).admin;
    const fichaEn = async (instante: string | Date, alumno: Pick<AlumnoDeRecuperables, 'alumnoId'>) =>
      fichaDe(await fichaDeRecuperablesApi(ctx, cuando(instante), alumno.alumnoId));
    async function conHabilitacion(sobre: Partial<Parameters<typeof sembrarHabilitacion>[1]> = {}) {
      const alumno = await sembrarAlumnoDeRecuperables(esc);
      const habilitacion = await sembrarHabilitacion(esc, {
        alumnoId: alumno.alumnoId,
        matriculaOrigenId: alumno.matriculaId,
        ...sobre,
      });
      return { alumno, habilitacion };
    }

    it('con fecha límite 15/12/2026: a 2026-12-16T04:59:59.999Z (aún 15/12 en Lima) es VIGENTE con sus disponibles, y a 05:00:00.000Z es VENCIDA con 0 disponibles', async () => {
      const { alumno, habilitacion } = await conHabilitacion({ cantidad: 3, usadas: 1, fechaLimite: '2026-12-15' });

      const antes = await fichaEn('2026-12-16T04:59:59.999Z', alumno);
      const despues = await fichaEn('2026-12-16T05:00:00.000Z', alumno);

      expect(antes.hoy).toBe('2026-12-15');
      expect(antes.claseRecuperables.find((h) => h.id === habilitacion.id)).toMatchObject({
        estadoVisible: 'VIGENTE',
        cantidad: 3,
        usadas: 1,
        disponibles: 2,
        fechaLimite: '2026-12-15',
      });
      expect(despues.hoy).toBe('2026-12-16');
      expect(despues.claseRecuperables.find((h) => h.id === habilitacion.id)).toMatchObject({
        estadoVisible: 'VENCIDA',
        cantidad: 3,
        usadas: 1,
        disponibles: 0,
      });
    });

    it('el vencimiento no escribe nada: leer antes y después de la medianoche de Lima no cambia ninguna fila (ninguna tarea cambia filas)', async () => {
      const { alumno } = await conHabilitacion({ fechaLimite: '2026-12-15' });
      await fichaEn('2026-12-16T04:59:59.999Z', alumno);
      const antes = await instantaneaCompleta(ctx, esc);

      await fichaEn('2026-12-16T05:00:00.000Z', alumno);
      await fichaEn('2026-12-17T15:00:00.000Z', alumno);

      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it.each([
      ['VIGENTE sin usos', { cantidad: 3, usadas: 0, fechaLimite: '2026-12-31' }, 'VIGENTE', 3],
      ['VIGENTE con un uso', { cantidad: 3, usadas: 1, fechaLimite: '2026-12-31' }, 'VIGENTE', 2],
      ['con la fecha límite de hoy (9/12)', { cantidad: 3, usadas: 0, fechaLimite: '2026-12-09' }, 'VIGENTE', 3],
      ['AGOTADA (todas usadas)', { cantidad: 3, usadas: 3, fechaLimite: '2026-12-31' }, 'AGOTADA', 0],
      ['VENCIDA (la fecha límite fue ayer)', { cantidad: 3, usadas: 0, fechaLimite: '2026-12-08' }, 'VENCIDA', 0],
      ['VENCIDA y con usos', { cantidad: 3, usadas: 1, fechaLimite: '2026-12-08' }, 'VENCIDA', 0],
      ['VENCIDA gana a AGOTADA', { cantidad: 3, usadas: 3, fechaLimite: '2026-12-08' }, 'VENCIDA', 0],
      [
        'ANULADA (con la fecha límite vigente)',
        { cantidad: 3, estado: 'ANULADA', fechaLimite: '2026-12-31' },
        'ANULADA',
        0,
      ],
      ['ANULADA gana a VENCIDA', { cantidad: 3, estado: 'ANULADA', fechaLimite: '2026-12-08' }, 'ANULADA', 0],
    ] as const)('%s: estado visible %s y %s disponibles', async (_nombre, sobre, estadoVisible, disponibles) => {
      const { alumno, habilitacion } = await conHabilitacion({ ...sobre, autorizadoEn: enLima('2026-12-01', '10:00') });

      const ficha = await fichaEn(AHORA_018, alumno);

      expect(ficha.claseRecuperables.find((h) => h.id === habilitacion.id)).toMatchObject({
        estadoVisible,
        disponibles,
      });
    });

    it('el estado de la ficha es el mismo para la secretaria y el administrador', async () => {
      const { alumno } = await conHabilitacion({ cantidad: 3, usadas: 1 });
      const cookies = sesionesEn(ctx, esc, AHORA_018);

      const delAdmin = await fichaDeRecuperablesApi(ctx, cookies.admin, alumno.alumnoId);
      const deLaSecretaria = await fichaDeRecuperablesApi(ctx, cookies.secretaria, alumno.alumnoId);

      expect(deLaSecretaria.texto).toBe(delAdmin.texto);
    });

    it('A y B no mezclan estados: una habilitación vencida de B no cambia lo de A', async () => {
      const { alumno } = await conHabilitacion({ cantidad: 2 });
      const deB = await sembrarAlumnoDeRecuperables(esc, { academia: 'B' });
      await sembrarHabilitacion(esc, {
        academia: 'B',
        alumnoId: deB.alumnoId,
        matriculaOrigenId: deB.matriculaId,
        fechaLimite: '2026-12-02',
      });

      const ficha = await fichaEn(AHORA_018, alumno);

      expect(ficha.claseRecuperables.map((h) => h.estadoVisible)).toEqual(['VIGENTE']);
    });
  },
);

describe('la ficha de recepción del alumno (criterio 11)', () => {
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
  const alumno = (opciones: Parameters<typeof sembrarAlumnoDeRecuperables>[1] = {}) =>
    sembrarAlumnoDeRecuperables(esc, opciones);
  const ficha = async (a: Pick<AlumnoDeRecuperables, 'alumnoId'>, cookie = cookies.admin) =>
    fichaDe(await fichaDeRecuperablesApi(ctx, cookie, a.alumnoId));

  it('responde { hoy, mesAnterior, claseRecuperables } con las claves exactas, el mes anterior con sus no usadas y una lista vacía sin habilitaciones', async () => {
    const a = await alumno();

    const respuesta = await fichaDeRecuperablesApi(ctx, cookies.admin, a.alumnoId);

    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_LA_FICHA_DE_RECUPERABLES);
    const cuerpo = fichaDe(respuesta);
    expect(cuerpo.hoy).toBe('2026-12-09');
    expect(Object.keys(cuerpo.mesAnterior ?? {}).sort()).toEqual(CLAVES_DEL_MES_ANTERIOR);
    expect(cuerpo.mesAnterior).toEqual({
      mes: '2026-11',
      clasesTotales: 12,
      clasesUsadas: 8,
      noUsadas: 4,
      estado: 'FINALIZADA',
      habilitable: true,
    });
    expect(cuerpo.claseRecuperables).toEqual([]);
  });

  it.each([
    ['con una habilitación VIGENTE de esa matrícula', 'ya-habilitada'],
    ['con todas las clases usadas', 'todas-usadas'],
    ['con el mes sin cerrar (noviembre VIGENTE)', 'mes-no-cerrado'],
    ['con el alumno INACTIVO', 'inactivo'],
  ] as const)('habilitable es falso %s', async (_nombre, caso) => {
    const a =
      caso === 'todas-usadas'
        ? await alumno({ clasesTotales: 12, clasesUsadas: 12 })
        : caso === 'mes-no-cerrado'
          ? await alumno({ estadoMatricula: 'VIGENTE' })
          : caso === 'inactivo'
            ? await alumno({ estado: 'INACTIVO' })
            : await alumno();
    if (caso === 'ya-habilitada') {
      await sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    }

    const cuerpo = await ficha(a);

    expect(cuerpo.mesAnterior?.habilitable).toBe(false);
    expect(cuerpo.mesAnterior?.mes).toBe('2026-11');
  });

  it('con la matrícula de noviembre VIGENTE, mesAnterior trae su estado VIGENTE; con una ANULADA anterior, habilitable vuelve a ser verdadero', async () => {
    const sinCerrar = await alumno({ estadoMatricula: 'VIGENTE' });
    const anulada = await alumno();
    await sembrarHabilitacion(esc, {
      alumnoId: anulada.alumnoId,
      matriculaOrigenId: anulada.matriculaId,
      estado: 'ANULADA',
    });

    expect((await ficha(sinCerrar)).mesAnterior).toMatchObject({ estado: 'VIGENTE', habilitable: false });
    expect((await ficha(anulada)).mesAnterior).toMatchObject({ estado: 'FINALIZADA', habilitable: true });
  });

  it('mesAnterior es null sin matrícula de M−1 (ninguna, solo octubre o una CANCELADA de noviembre)', async () => {
    const ninguna = await alumno({ sinMatricula: true });
    const cancelada = await alumno({ estadoMatricula: 'CANCELADA' });

    expect((await ficha(ninguna)).mesAnterior).toBeNull();
    expect((await ficha(cancelada)).mesAnterior).toBeNull();
  });

  it('con una habilitación, trae todos sus campos con las claves exactas, la autorización y la anulación nula, sin DNI', async () => {
    const a = await alumno();
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      cantidad: 3,
      usadas: 1,
      fechaLimite: '2026-12-20',
      motivo: 'Viaje por trabajo',
      autorizadoPor: esc.e.adminA2.id,
    });

    const respuesta = await fichaDeRecuperablesApi(ctx, cookies.secretaria, a.alumnoId);

    const [item, ...resto] = fichaDe(respuesta).claseRecuperables;
    expect(resto).toEqual([]);
    expect(Object.keys(item ?? {}).sort()).toEqual(CLAVES_DE_LA_CLASE_RECUPERABLE);
    expect(Object.keys(item?.autorizadoPor ?? {}).sort()).toEqual(CLAVES_DEL_AUTORIZADOR);
    expect(item).toMatchObject({
      id: habilitacion.id,
      mesOrigen: '2026-11',
      cantidad: 3,
      usadas: 1,
      disponibles: 2,
      fechaLimite: '2026-12-20',
      motivo: 'Viaje por trabajo',
      estadoVisible: 'VIGENTE',
      autorizadoPor: { nombres: esc.e.adminA2.nombres, apellidos: esc.e.adminA2.apellidos },
      anulacion: null,
    });
    expect(new Date(item?.autorizadoEn ?? '').toISOString()).toBe(habilitacion.autorizadoEn.toISOString());
    for (const privado of [a.dni, esc.e.adminA2.dni]) expect(respuesta.texto).not.toContain(privado);
    expect(respuesta.texto).not.toMatch(/ficha_?m[eé]dica|apoderado|telefono/i);
  });

  it('una habilitación anulada trae su anulación { en, motivo } y 0 disponibles', async () => {
    const a = await alumno();
    const anuladaEn = enLima('2026-12-03', '09:30');
    await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      estado: 'ANULADA',
      anuladoEn: anuladaEn,
      motivoAnulacion: 'Se habilitó por error',
    });

    const [item] = (await ficha(a)).claseRecuperables;

    expect(item).toMatchObject({ estadoVisible: 'ANULADA', disponibles: 0 });
    expect(Object.keys(item?.anulacion ?? {}).sort()).toEqual(CLAVES_DE_LA_ANULACION);
    expect(item?.anulacion?.motivo).toBe('Se habilitó por error');
    expect(new Date(item?.anulacion?.en ?? '').toISOString()).toBe(anuladaEn.toISOString());
  });

  it('trae las habilitaciones de los últimos 12 meses por autorizado_en, de la más nueva a la más vieja (la de hace 14 meses no sale)', async () => {
    const a = await alumno();
    const mesesDeOrigen = [
      { mes: { anio: 2025, mes: 9 }, autorizada: enLima('2025-10-05', '10:00') },
      { mes: { anio: 2026, mes: 1 }, autorizada: enLima('2026-02-05', '10:00') },
      { mes: { anio: 2026, mes: 6 }, autorizada: enLima('2026-07-05', '10:00') },
    ];
    const ids: string[] = [];
    for (const { mes, autorizada } of mesesDeOrigen) {
      const origen = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: origen,
        autorizadoEn: autorizada,
        fechaLimite: '2026-12-31',
      });
      ids.push(h.id);
    }
    const reciente = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      autorizadoEn: enLima('2026-12-02', '10:00'),
    });

    const cuerpo = await ficha(a);

    expect(cuerpo.claseRecuperables.map((h) => h.id)).toEqual([reciente.id, ids[2], ids[1]]);
  });

  it('no escribe, no bloquea y no audita: ninguna sentencia lleva FOR UPDATE ni escribe, y la auditoría y las tablas no cambian', async () => {
    const a = await alumno();
    await sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    await fichaDeRecuperablesApi(ctx, cookies.admin, a.alumnoId);
    const antes = await instantaneaCompleta(ctx, esc);
    const auditadas = await contarAuditoriaDeRecuperables(A());

    const { resultado, sentencias } = await grabarSentencias(() =>
      fichaDeRecuperablesApi(ctx, cookies.admin, a.alumnoId),
    );

    expect(resultado.status, resultado.texto.slice(0, 200)).toBe(200);
    expect(
      sentencias.filter((sentencia) => BLOQUEOS.test(sentencia)),
      'sin bloqueos',
    ).toEqual([]);
    expect(
      sentencias.filter((sentencia) => ESCRITURAS.test(sentencia)),
      'sin escrituras',
    ).toEqual([]);
    expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    expect(await contarAuditoriaDeRecuperables(A())).toBe(auditadas);
  });

  it('con la fila del alumno, la de sus matrículas y la de sus habilitaciones retenidas con FOR UPDATE, la ficha responde sin esperar', async () => {
    const a = await alumno();
    await sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    const retenedor = await abrirRetenedor(A());
    try {
      await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
        A(),
        a.alumnoId,
      ]);
      await retenedor.consultar(
        'SELECT id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY id FOR UPDATE',
        [A(), a.alumnoId],
      );
      await retenedor.consultar(
        'SELECT id FROM clases_recuperables WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY id FOR UPDATE',
        [A(), a.alumnoId],
      );

      const respuesta = await conLimiteCorto(fichaDeRecuperablesApi(ctx, cookies.admin, a.alumnoId));

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(await retenedor.sesionesEsperando(), 'la lectura no espera una fila').toBe(0);
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  });

  it('la ficha refleja lo que hacen habilitar y anular por la API: habilitar suma una, anular la deja ANULADA y habilitable vuelve a ser verdadero', async () => {
    const a = await alumno();

    const creada = await habilitarApi(ctx, cookies.admin, a.alumnoId, cuerpoHabilitacion({ cantidad: 2 }));
    const despuesDeHabilitar = await ficha(a);
    const id = (creada.body?.['claseRecuperable'] as { id: string }).id;
    await anularHabilitacionApi(ctx, cookies.admin, id, { motivo: 'Se habilitó por error' });
    const despuesDeAnular = await ficha(a);

    expect(despuesDeHabilitar.mesAnterior?.habilitable).toBe(false);
    expect(despuesDeHabilitar.claseRecuperables.map((h) => h.estadoVisible)).toEqual(['VIGENTE']);
    expect(despuesDeAnular.mesAnterior?.habilitable).toBe(true);
    expect(despuesDeAnular.claseRecuperables.map((h) => h.estadoVisible)).toEqual(['ANULADA']);
  });
});
