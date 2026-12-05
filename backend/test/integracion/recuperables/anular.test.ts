// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { enLima, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_RECUPERABLES_ANULADAS,
  ACCION_RECUPERABLES_HABILITADAS,
  AHORA_018,
  anularHabilitacionApi,
  type AlumnoDeRecuperables,
  camposConError,
  CLAVES_DE_LA_ANULACION,
  CLAVES_DE_LA_CLASE_RECUPERABLE,
  codigoDe,
  cuerpoAnulacionDeRecuperables,
  cuerpoHabilitacion,
  habilitacionDe,
  type HabilitacionSembrada,
  habilitarApi,
  instantaneaSinHabilitaciones,
  leerHabilitacionPorId,
  leerHabilitaciones,
  prepararEscenarioDe018a,
  rechazoDeRecuperables,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterios 8 y 9 (críticos, DR-4, RN-22, 11.4). `POST /api/clases-recuperables/{id}/anulacion` con `{ motivo }` (3 a 200 visibles) pasa una `VIGENTE` a `ANULADA` con el actor, «ahora» (o `autorizado_en`, si el reloj quedó por detrás) y el motivo, y responde 200 con `{ claseRecuperable }`. Ya `ANULADA`: 200 sin escribir ni auditar. Con `usadas` mayor que 0: 409 `RECUPERABLES_CON_USO`. Orden: el actor vigente → el alumno con `FOR UPDATE` → la habilitación con `FOR UPDATE` → «ahora» → decisiones. Desde la anulación, la matrícula de origen se puede habilitar de nuevo. Editar no existe. Auditoría (criterio 9):
// `CLASES_RECUPERABLES_ANULADAS` (entidad `clase_recuperable`) con su `motivo`, en la misma transacción, con la IP y sin DNI; un 200 de reintento o un rechazo no audita. La parte de [018b] (una agendada que aparta) no está en esta entrega.
// Lecturas estrictas elegidas: (1) el reloj va en el miércoles 9/12/2026 a las 10:00 de Lima y la sesión se firma para ese instante; (2) «ya `ANULADA`: 200» devuelve la misma anulación que la primera vez (con el motivo de la primera), aunque el reintento traiga otro motivo; (3) «si el reloj quedó por detrás» se prueba con una habilitación sembrada con `autorizado_en` una hora después de «ahora»: `anulado_en` queda igual a `autorizado_en` y no antes (el `CHECK anulado_en ≥ autorizado_en` lo exige); (4) el 200 de un reintento no cambia ninguna fila ni audita; (5) las anulaciones no tocan matrículas, asistencias, faltas, cupos, pagos ni caja; (6) `anulacion`
// de la respuesta es `{ en, motivo }`, `disponibles` es 0 y `estadoVisible` es `ANULADA`.

describe('anular clases recuperables (criterios 8 y 9)', () => {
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
  const alumno = (): Promise<AlumnoDeRecuperables> => sembrarAlumnoDeRecuperables(esc);
  async function conHabilitacion(
    sobre: Partial<Parameters<typeof sembrarHabilitacion>[1]> = {},
  ): Promise<{ alumno: AlumnoDeRecuperables; habilitacion: HabilitacionSembrada }> {
    const a = await alumno();
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      ...sobre,
    });
    return { alumno: a, habilitacion };
  }
  const anular = (id: string, sobre: Objeto = {}, cookie = cookies.admin) =>
    anularHabilitacionApi(ctx, cookie, id, cuerpoAnulacionDeRecuperables(sobre));
  const auditoria = () => leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_ANULADAS);

  describe('el caso que sale bien', () => {
    it('responde 200 con { claseRecuperable } ANULADA con las claves exactas, su anulación y 0 disponibles, y guarda al actor, «ahora» y el motivo', async () => {
      const { habilitacion } = await conHabilitacion({ cantidad: 3 });

      const respuesta = await anular(habilitacion.id, { motivo: 'Se habilitó por error' }, cookies.admin2);

      expect(Object.keys(respuesta.body ?? {})).toEqual(['claseRecuperable']);
      const anulada = habilitacionDe(respuesta, 200);
      expect(Object.keys(anulada).sort()).toEqual(CLAVES_DE_LA_CLASE_RECUPERABLE);
      expect(anulada).toMatchObject({
        id: habilitacion.id,
        estadoVisible: 'ANULADA',
        disponibles: 0,
        cantidad: 3,
        usadas: 0,
      });
      expect(Object.keys(anulada.anulacion ?? {}).sort()).toEqual(CLAVES_DE_LA_ANULACION);
      expect(anulada.anulacion?.motivo).toBe('Se habilitó por error');
      expect(new Date(anulada.anulacion?.en ?? '').toISOString()).toBe(AHORA_018.toISOString());
      const fila = await leerHabilitacionPorId(A(), habilitacion.id);
      expect(fila).toMatchObject({
        estado: 'ANULADA',
        anulado_por: esc.e.adminA2.id,
        motivo_anulacion: 'Se habilitó por error',
        usadas: 0,
        cantidad: 3,
      });
      expect(fila.anulado_en?.toISOString()).toBe(AHORA_018.toISOString());
    });

    it('si el reloj quedó por detrás de autorizado_en, anulado_en queda igual a autorizado_en', async () => {
      const futura = enLima('2026-12-09', '11:00');
      const { habilitacion } = await conHabilitacion({ autorizadoEn: futura });

      const respuesta = await anular(habilitacion.id);

      expect(habilitacionDe(respuesta, 200).estadoVisible).toBe('ANULADA');
      const fila = await leerHabilitacionPorId(A(), habilitacion.id);
      expect(fila.anulado_en?.toISOString()).toBe(futura.toISOString());
    });

    it('no toca matrículas, asistencias, faltas, cupos, pagos ni caja, ni la habilitación de otro alumno', async () => {
      const { habilitacion } = await conHabilitacion();
      const otra = await conHabilitacion();
      const antes = await instantaneaSinHabilitaciones(esc);
      const antesOtra = await leerHabilitacionPorId(A(), otra.habilitacion.id);

      habilitacionDe(await anular(habilitacion.id), 200);

      expect(await instantaneaSinHabilitaciones(esc)).toBe(antes);
      expect(await leerHabilitacionPorId(A(), otra.habilitacion.id)).toEqual(antesOtra);
    });

    it('desde la anulación, la matrícula de origen se puede habilitar de nuevo (201), y la anulada no cuenta como YA_HABILITADAS', async () => {
      const { alumno: a, habilitacion } = await conHabilitacion();
      habilitacionDe(await anular(habilitacion.id), 200);

      const nueva = await habilitarApi(ctx, cookies.admin, a.alumnoId, cuerpoHabilitacion({ cantidad: 3 }));

      expect(habilitacionDe(nueva, 201)).toMatchObject({ cantidad: 3, estadoVisible: 'VIGENTE' });
      const estados = (await leerHabilitaciones(A())).filter((h) => h.alumno_id === a.alumnoId).map((h) => h.estado);
      expect(estados.sort()).toEqual(['ANULADA', 'VIGENTE']);
    });

    it('se puede anular una habilitación que ya venció (sin usos): la fecha límite no la protege', async () => {
      const { habilitacion } = await conHabilitacion({
        fechaLimite: '2026-12-05',
        autorizadoEn: enLima('2026-12-01', '10:00'),
      });
      const respuesta = await anular(habilitacion.id);

      expect(habilitacionDe(respuesta, 200).estadoVisible).toBe('ANULADA');
    });
  });

  describe('lo que no se anula', () => {
    it('una habilitación con usos (usadas mayor que 0, también AGOTADA) responde 409 RECUPERABLES_CON_USO, y no escribe ni audita', async () => {
      const conUso = await conHabilitacion({ cantidad: 3, usadas: 1 });
      const agotada = await conHabilitacion({ cantidad: 2, usadas: 2 });
      const antes = await leerHabilitaciones(A());

      for (const { habilitacion } of [conUso, agotada]) {
        const respuesta = await anular(habilitacion.id);

        rechazoDeRecuperables(respuesta, 'RECUPERABLES_CON_USO');
      }

      expect(await leerHabilitaciones(A())).toEqual(antes);
      expect(await auditoria()).toEqual([]);
    });

    it('ya ANULADA responde 200 con la misma anulación, sin escribir ni auditar de nuevo (aunque el reintento traiga otro motivo)', async () => {
      const { habilitacion } = await conHabilitacion();
      const primera = await anular(habilitacion.id, { motivo: 'Se habilitó por error' });
      const antes = await leerHabilitaciones(A());
      const auditadas = await auditoria();

      const repetida = await anular(habilitacion.id, { motivo: 'Otro motivo diferente' });

      expect(habilitacionDe(repetida, 200)).toEqual(habilitacionDe(primera, 200));
      expect(await leerHabilitaciones(A())).toEqual(antes);
      expect(await auditoria()).toHaveLength(auditadas.length);
      expect(auditadas).toHaveLength(1);
    });

    it('una habilitación sembrada ANULADA responde 200 sin escribir ni auditar', async () => {
      const { habilitacion } = await conHabilitacion({ estado: 'ANULADA', motivoAnulacion: 'Anulada antes' });
      const antes = await leerHabilitaciones(A());

      const respuesta = await anular(habilitacion.id);

      expect(habilitacionDe(respuesta, 200)).toMatchObject({ estadoVisible: 'ANULADA' });
      expect(habilitacionDe(respuesta, 200).anulacion?.motivo).toBe('Anulada antes');
      expect(await leerHabilitaciones(A())).toEqual(antes);
      expect(await auditoria()).toEqual([]);
    });
  });

  describe('el cuerpo inválido responde 400 SOLICITUD_INVALIDA con el campo', () => {
    it.each([
      ['un motivo de 2 caracteres', { motivo: 'ab' }, 'motivo'],
      ['un motivo de 201 caracteres', { motivo: 'a'.repeat(201) }, 'motivo'],
      ['un motivo de solo espacios', { motivo: '      ' }, 'motivo'],
      ['un motivo numérico', { motivo: 12 }, 'motivo'],
      ['sin motivo', { motivo: undefined }, 'motivo'],
      ['un campo de más (estado)', { estado: 'VIGENTE' }, ''],
      ['un campo de más (usadas)', { usadas: 0 }, ''],
    ] as [string, Objeto, string][])('%s', async (_nombre, sobre, campo) => {
      const { habilitacion } = await conHabilitacion();
      const antes = await leerHabilitaciones(A());

      const respuesta = await anular(habilitacion.id, sobre);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      if (campo) expect(camposConError(respuesta)).toContain(campo);
      expect(await leerHabilitaciones(A())).toEqual(antes);
      expect(await auditoria()).toEqual([]);
    });

    it('un motivo de 3 y uno de 200 caracteres se aceptan', async () => {
      const corta = await conHabilitacion();
      const larga = await conHabilitacion();

      const r3 = await anular(corta.habilitacion.id, { motivo: 'abc' });
      const r200 = await anular(larga.habilitacion.id, { motivo: 'a'.repeat(200) });

      expect(habilitacionDe(r3, 200).anulacion?.motivo).toBe('abc');
      expect(habilitacionDe(r200, 200).anulacion?.motivo).toHaveLength(200);
    });

    it('un cuerpo que no es un objeto responde 400 SOLICITUD_INVALIDA', async () => {
      const { habilitacion } = await conHabilitacion();

      for (const cuerpo of [[], 'texto', 42, null]) {
        const respuesta = await anularHabilitacionApi(ctx, cookies.admin, habilitacion.id, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect((await leerHabilitacionPorId(A(), habilitacion.id)).estado).toBe('VIGENTE');
    });

    it('una habilitación que no existe responde 404 NO_ENCONTRADO', async () => {
      const respuesta = await anular(randomUUID());

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
    });
  });

  describe('auditoría (criterio 9)', () => {
    it('una anulación deja una fila CLASES_RECUPERABLES_ANULADAS con la entidad, el actor, la IP y el motivo, sin DNI', async () => {
      const { alumno: a, habilitacion } = await conHabilitacion();

      habilitacionDe(await anular(habilitacion.id, { motivo: 'Se habilitó por error' }, cookies.admin2), 200);

      const filas = await auditoria();
      expect(filas).toHaveLength(1);
      const [fila] = filas;
      expect(fila).toMatchObject({
        entidad: 'clase_recuperable',
        entidad_id: habilitacion.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA2.id,
        motivo: 'Se habilitó por error',
      });
      expect(fila?.ip).toMatch(IP_RE);
      expect(JSON.stringify(fila)).not.toContain(a.dni);
      expect(JSON.stringify(fila)).not.toContain(esc.e.adminA2.dni);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_HABILITADAS)).toEqual([]);
    });

    it('un reintento (200) y un rechazo (409, 400 y 404) no auditan', async () => {
      const { habilitacion } = await conHabilitacion();
      const conUso = await conHabilitacion({ usadas: 1 });
      habilitacionDe(await anular(habilitacion.id), 200);

      const reintento = await anular(habilitacion.id);
      const r409 = await anular(conUso.habilitacion.id);
      const r400 = await anular(conUso.habilitacion.id, { motivo: 'no' });
      const r404 = await anular(randomUUID());

      expect([reintento.status, r409.status, r400.status, r404.status]).toEqual([200, 409, 400, 404]);
      expect(await auditoria()).toHaveLength(1);
    });
  });
});
