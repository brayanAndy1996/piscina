// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterio 39): con consentimiento, la foto del administrador queda `VISIBLE` y la del entrenador `PENDIENTE`.)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDelAlmacen,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  multimediaDe,
  type OpcionesAlumnoDe014,
  prepararEscenarioDeMultimedia,
  sembrarConsentimientoImagen,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';

// Criterio 11 (crítico, HU-22, RNF-05, Ley 29733, DR-5): sin consentimiento no se sube nada. Si el alumno no tiene consentimiento de imagen vigente (no hay fila `IMAGEN`, o la más reciente tiene `aceptado = false`, sea de la inscripción o de recepción), la subida responde 409 `SIN_CONSENTIMIENTO_DE_IMAGEN`, sin escribir ni dejar
// archivos, para el administrador y para el entrenador, sea menor o adulto. Pruebas: un alumno que no marcó la casilla en la inscripción; uno que la marcó y después recepción registró la revocación; uno sin la casilla que después recepción autorizó (se acepta); un consentimiento aceptado de otro alumno o de la misma persona en otra academia no cuenta.
// Lecturas estrictas elegidas: «vigente» es la fila `IMAGEN` con el `aceptado_en` más reciente (sin importar en qué orden se insertaron), venga de la inscripción (con solicitud) o de recepción (con `registrado_por`); «no marcó la casilla» son los dos casos de la inscripción: sin fila `IMAGEN` y con una fila `aceptado = false`; el consentimiento que dio el apoderado de un menor sigue
// vigente cuando la persona ya cumplió 18 (caso límite de la spec); el rechazo no deja filas, archivos ni auditoría (instantánea de todas las tablas de A y B y del almacén).

describe('sin consentimiento de imagen no se sube nada (criterio 11)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosDelAlmacen(ctx.raiz),
  });
  const alumnoDe = (opciones: Partial<OpcionesAlumnoDe014> = {}) =>
    crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'ConsentimientoZq', ...opciones });

  /** El administrador y E1 reciben 409 SIN_CONSENTIMIENTO_DE_IMAGEN y no cambia nada. */
  async function sinConsentimiento(alumnoId: string, nombre: string): Promise<void> {
    await exigirFuncionalidadDe014(ctx);
    const antes = await instantanea();
    for (const cookie of [sesiones.e1, sesiones.admin]) {
      const respuesta = await subirMultimedia(ctx, alumnoId, { cookie });
      expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${respuesta.texto.slice(0, 200)}`).toEqual([
        409,
        'SIN_CONSENTIMIENTO_DE_IMAGEN',
      ]);
    }
    expect(await instantanea(), `${nombre}: no escribe ni deja archivos`).toEqual(antes);
    expect(await multimediaDe(A(), alumnoId)).toEqual([]);
  }

  /** El administrador y E1 suben una foto cada uno (201). */
  async function conConsentimiento(alumnoId: string, nombre: string): Promise<void> {
    await exigirFuncionalidadDe014(ctx);
    await exigirModeloDe041b();
    for (const cookie of [sesiones.e1, sesiones.admin]) {
      const respuesta = await subirMultimedia(ctx, alumnoId, { cookie });
      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(201);
    }
    const filas = await multimediaDe(A(), alumnoId);
    expect(filas).toHaveLength(2);
    expect(filas.map((fila) => [fila.subido_por, fila.estado]).sort()).toEqual(
      [
        [esc.E1.id, 'PENDIENTE'],
        [esc.e.adminA.id, 'VISIBLE'],
      ].sort(),
    );
  }

  it('un adulto que no marcó la casilla en la inscripción (sin fila IMAGEN) no puede recibir fotos', async () => {
    const alumno = await alumnoDe({ imagen: 'ninguna' });

    await sinConsentimiento(alumno.alumnoId, 'adulto sin fila');
  });

  it('un adulto con la fila de la inscripción en aceptado = false no puede recibir fotos', async () => {
    const alumno = await alumnoDe({ imagen: 'rechazada' });

    await sinConsentimiento(alumno.alumnoId, 'adulto con aceptado = false');
  });

  it('un menor (con apoderado) que no marcó la casilla no puede recibir fotos, con fila rechazada o sin fila', async () => {
    const sinFila = await alumnoDe({ conApoderado: true, imagen: 'ninguna' });
    const rechazado = await alumnoDe({ conApoderado: true, imagen: 'rechazada' });

    await sinConsentimiento(sinFila.alumnoId, 'menor sin fila');
    await sinConsentimiento(rechazado.alumnoId, 'menor con aceptado = false');
  });

  it('un alumno que marcó la casilla en la inscripción recibe fotos (control), sea menor o adulto', async () => {
    const adulto = await alumnoDe();
    const menor = await alumnoDe({ conApoderado: true });

    await conConsentimiento(adulto.alumnoId, 'adulto con la casilla');
    await conConsentimiento(menor.alumnoId, 'menor con la casilla');
  });

  it('uno que marcó la casilla y después recepción registró la revocación ya no recibe fotos', async () => {
    const alumno = await alumnoDe();
    await sembrarConsentimientoImagen(alumno, {
      origen: 'RECEPCION',
      registradoPor: esc.e.secretariaA.id,
      aceptado: false,
      aceptadoEn: new Date('2026-11-10T15:00:00.000Z'),
    });

    await sinConsentimiento(alumno.alumnoId, 'revocación de recepción');
  });

  it.each([
    ['sin fila en la inscripción', 'ninguna'],
    ['con la casilla sin marcar (aceptado = false)', 'rechazada'],
  ] as const)(
    'uno %s que después recepción autorizó recibe fotos (se acepta, gana la más reciente)',
    async (_nombre, imagen) => {
      const alumno = await alumnoDe({ imagen });
      await sembrarConsentimientoImagen(alumno, {
        origen: 'RECEPCION',
        registradoPor: esc.e.secretariaA.id,
        aceptado: true,
        aceptadoEn: new Date('2026-11-10T15:00:00.000Z'),
      });

      await conConsentimiento(alumno.alumnoId, 'autorización de recepción');
    },
  );

  it('revocar y volver a autorizar: gana la más reciente, así que recibe fotos', async () => {
    const alumno = await alumnoDe();
    await sembrarConsentimientoImagen(alumno, {
      origen: 'RECEPCION',
      registradoPor: esc.e.secretariaA.id,
      aceptado: false,
      aceptadoEn: new Date('2026-11-10T15:00:00.000Z'),
    });
    await sembrarConsentimientoImagen(alumno, {
      origen: 'RECEPCION',
      registradoPor: esc.e.secretariaA.id,
      aceptado: true,
      aceptadoEn: new Date('2026-11-12T15:00:00.000Z'),
    });

    await conConsentimiento(alumno.alumnoId, 'revocación y nueva autorización');
  });

  it('lo vigente es el aceptado_en más reciente, no el último insertado: una autorización con fecha posterior insertada antes gana a una revocación con fecha anterior insertada después', async () => {
    const alumno = await alumnoDe({ imagen: 'ninguna' });
    await sembrarConsentimientoImagen(alumno, {
      origen: 'RECEPCION',
      registradoPor: esc.e.secretariaA.id,
      aceptado: true,
      aceptadoEn: new Date('2026-11-12T15:00:00.000Z'),
    });
    await sembrarConsentimientoImagen(alumno, {
      origen: 'RECEPCION',
      registradoPor: esc.e.secretariaA.id,
      aceptado: false,
      aceptadoEn: new Date('2026-11-05T15:00:00.000Z'),
    });

    await conConsentimiento(alumno.alumnoId, 'la fecha manda');
  });

  it('un consentimiento aceptado de otro alumno no cuenta: un hermano con autorización no autoriza al otro', async () => {
    const sin = await alumnoDe({ imagen: 'ninguna', apellidos: 'SinZq' });
    await alumnoDe({ apellidos: 'ConZq' });

    await sinConsentimiento(sin.alumnoId, 'el consentimiento de otro alumno');
  });

  it('el consentimiento de otro tipo no cuenta: solo uno de tipo IMAGEN autoriza las fotos', async () => {
    const alumno = await alumnoDe({ imagen: 'ninguna' });
    // La inscripción ya guardó los dos consentimientos obligatorios (datos personales y deslinde, aceptados): no autorizan las fotos.
    await sinConsentimiento(alumno.alumnoId, 'DATOS_PERSONALES y DESLINDE no son IMAGEN');
  });

  it('el consentimiento que dio el apoderado de un menor sigue vigente cuando la persona ya cumplió 18 años', async () => {
    const alumno = await alumnoDe({ conApoderado: true, fechaNacimiento: '2008-06-15' });

    await conConsentimiento(alumno.alumnoId, 'mayor de edad con el consentimiento del apoderado');
  });
});
