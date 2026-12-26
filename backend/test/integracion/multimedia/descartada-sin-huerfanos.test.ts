// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 39 y 47): la subida de un entrenador que termina bien queda `PENDIENTE` y sus archivos, como los de una `VISIBLE`, se quedan.)
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  cuerpoConsentimiento,
  ejecutarLimpieza,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  fotoPorId,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  rutaConsentimiento,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe } from '../../utilidades/escenario-panel';
import { AlmacenDeFallosDePrueba } from '../../utilidades/inscripciones-005b';

// Criterio 33 (crítico, ataque ronda 1, F-1; RNF-05, Ley 29733, DR-6; criterios 14, 24 y 25; DT-22 y DT-27): una subida descartada no deja archivos para siempre. Una fila que pasa de `SUBIENDO` a `DESCARTADA` (por la revocación, por la tarea o por la propia subida) no queda con `archivos_borrados_en` anotado mientras su subida todavía pueda escribir archivos:
//   - la subida no escribe ningún archivo si ya pasaron 15 minutos desde el `creado_en` de su fila: borra lo que haya escrito y responde 500;
//   - la revocación y la propia subida pueden borrar los archivos de una `DESCARTADA`, pero nunca anotan su `archivos_borrados_en`;
//   - solo la tarea anota `archivos_borrados_en` de una `DESCARTADA`, y solo si su `creado_en` es anterior a «ahora» menos 30 minutos (15 de la subida y 15 de margen), después de haber borrado sus dos archivos en esa misma vuelta.
// Si la subida escribe sus archivos después de que la fila se descartó, y su propio borrado falla o el proceso muere, una vuelta posterior de la tarea borra esos archivos: al terminar esa vuelta no queda ningún archivo con la clave de una fila que no está `VISIBLE`. Los casos del criterio:
//   a) la revocación descarta la fila entre la reserva y el guardado; la subida escribe los dos archivos y su borrado falla: la fila sigue `DESCARTADA` con `archivos_borrados_en` nulo; una vuelta de la tarea a los 29:59 del `creado_en` no lo anota; una a los 30:01 borra los dos archivos y lo anota, y el almacén queda sin archivos del alumno;
//   b) lo mismo cuando la tarea vence la fila (a los 15:01) mientras la subida está detenida antes de guardar;
//   c) el proceso muere después de escribir los archivos de una fila ya descartada (los archivos se escriben directo en el almacén con sus claves): la vuelta posterior a los 30 minutos los borra;
//   d) una subida cuyo guardado empieza a los 15:01 del `creado_en` no escribe nada y responde 500.
// Cómo se prueba: `RELOJ` fijo en `AHORA_012`, que es el `creado_en` de la fila de la subida; el almacén de prueba (`AlmacenDeFallosDePrueba`) avisa en cada `guardar` y la prueba, desde ese aviso, hace la revocación por la API (a), una vuelta de la tarea a los 15:01 (b) o hace fallar el borrado; en (d) el reloj de la aplicación se adelanta 15 minutos y 1 segundo en el instante en que se confirma
// la reserva (la prueba mira, en el controlador de `pg`, el `COMMIT` de la transacción que inserta en `multimedia`), así que el guardado empieza a los 15:01. Las vueltas de la tarea reciben su instante («ahora») por parámetro: 14:59, 15:01, 29:59 y 30:01 del `creado_en`.
// Lecturas estrictas elegidas: la hora de la subida se cuenta desde `creado_en`, que es `AHORA_012` porque el reloj está fijo; «a los 29:59» y «a los 30:01» son el `creado_en` más 29 minutos 59 segundos y más 30 minutos 1 segundo; la subida del caso a) y b) responde 409 o 500 según qué la rechace (no se exige: solo que la fila no queda `VISIBLE`); «no queda ningún archivo con la clave de una fila que
// no está `VISIBLE`» es que los archivos del almacén son exactamente los de las filas `VISIBLE`; «la subida y la revocación nunca anotan» se comprueba con un almacén sano (el borrado propio de la subida funciona y la fila queda igual sin anotar); en (d) se acepta que la fila quede `SUBIENDO` o `DESCARTADA` después de la respuesta y se exige `DESCARTADA` sin archivos después de una vuelta de la tarea a los 30:01.

const MINUTO = 60_000;
const T0 = AHORA_012;
const despues = (minutos: number, segundos = 0): Date => new Date(T0.getTime() + minutos * MINUTO + segundos * 1000);

describe('una subida descartada no deja archivos para siempre (criterio 33)', () => {
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let restaurarPg: (() => void) | undefined;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id],
      plan: esc.planUno,
      clasesTotales: 4,
      nombres: 'Ana',
      apellidos: 'HuerfanosZq',
    });
    await exigirFuncionalidadDe014(ctx);
    fallos.alGuardar = undefined;
    fallos.alBorrar = undefined;
    fallos.fallarGuardar = false;
    fallos.fallarBorrar = false;
    fallos.llamadas.length = 0;
  });
  afterEach(() => {
    restaurarPg?.();
    restaurarPg = undefined;
    if (fallos) fallos.alGuardar = undefined;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const subir = () => subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1, plazoMs: 25_000 });
  const filas = () => multimediaDe(A(), alumno.alumnoId);
  const archivos = () => archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId);
  const revocar = () =>
    ctx.http.post(rutaConsentimiento(alumno.alumnoId), cuerpoConsentimiento(false), { cookie: sesiones.secretaria });

  /** Entre la reserva y el guardado de la foto (en el primer `guardar`), hace `entremedio`; y desde el segundo `guardar` el borrado del almacén falla si se pide. */
  const entreLaReservaYElGuardado = (entremedio: () => Promise<unknown>, borradoFalla: boolean) => {
    let llamadas = 0;
    fallos.alGuardar = async () => {
      llamadas += 1;
      if (llamadas === 1) await entremedio();
      if (llamadas === 2 && borradoFalla) fallos.fallarBorrar = true;
    };
  };

  /** Los archivos del almacén son exactamente los de las filas VISIBLE o PENDIENTE del alumno. */
  async function soloLosDeLasVisibles(nombre: string): Promise<void> {
    const visibles = (await filas())
      .filter((fila) => fila.estado === 'VISIBLE' || fila.estado === 'PENDIENTE')
      .flatMap((fila) => [fila.archivo_clave, fila.miniatura_clave]);
    expect(archivos().sort(), nombre).toEqual(visibles.sort());
  }

  /** Lo que dicen a) y b) una vez que la subida terminó con el borrado caído: la fila descartada sin anotar, los archivos todavía ahí y la tarea que decide después. */
  async function despuesDeLaSubidaConElBorradoCaido(): Promise<string> {
    const [fila] = await filas();
    expect(fila, 'la reserva dejó su fila').toBeDefined();
    expect(fila!.estado, 'la fila quedó DESCARTADA').toBe('DESCARTADA');
    expect(fila!.archivos_borrados_en, 'ni la revocación ni la subida anotan archivos_borrados_en').toBeNull();
    expect(archivos(), 'los dos archivos se escribieron y el borrado falló').toHaveLength(2);
    fallos.fallarBorrar = false;
    fallos.alGuardar = undefined;

    await ejecutarLimpieza(ctx, despues(29, 59));
    const a2959 = (await fotoPorId(A(), fila!.id))!;
    expect(a2959.archivos_borrados_en, 'a los 29:59 la tarea todavía no lo anota').toBeNull();

    await ejecutarLimpieza(ctx, despues(30, 1));
    const a3001 = (await fotoPorId(A(), fila!.id))!;
    expect(a3001.estado).toBe('DESCARTADA');
    expect(a3001.archivos_borrados_en, 'a los 30:01 la tarea borra los dos archivos y lo anota').not.toBeNull();
    expect(archivos(), 'después de esa vuelta el almacén no tiene archivos del alumno').toEqual([]);
    await soloLosDeLasVisibles('ningún archivo con la clave de una fila que no está VISIBLE');
    return fila!.id;
  }

  describe('a) la revocación descarta la fila entre la reserva y el guardado', () => {
    it('la subida escribe los dos archivos y su borrado falla: la fila sigue DESCARTADA sin anotar, la tarea a los 29:59 no la anota y a los 30:01 borra los archivos y la anota', async () => {
      let revocacion: Awaited<ReturnType<typeof revocar>> | undefined;
      entreLaReservaYElGuardado(async () => {
        revocacion = await revocar();
      }, true);

      const respuesta = await subir();

      expect(revocacion?.status, revocacion?.texto.slice(0, 200)).toBe(201);
      expect(respuesta.status, 'la subida no termina visible').not.toBe(201);
      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBeLessThan(600);
      await despuesDeLaSubidaConElBorradoCaido();
    });

    it('con el almacén sano, la propia subida borra sus archivos pero no anota archivos_borrados_en: la fila queda DESCARTADA con el campo nulo', async () => {
      entreLaReservaYElGuardado(async () => {
        await revocar();
      }, false);

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto.slice(0, 200)).not.toBe(201);
      const [fila] = await filas();
      expect(fila!.estado).toBe('DESCARTADA');
      await vi.waitFor(() => expect(archivos(), 'la subida borró lo que escribió').toEqual([]), {
        timeout: 3000,
        interval: 25,
      });
      expect((await fotoPorId(A(), fila!.id))!.archivos_borrados_en, 'la subida nunca anota el borrado').toBeNull();
      // La tarea, pasado el margen, lo anota sin dejar nada.
      await ejecutarLimpieza(ctx, despues(30, 1));
      expect((await fotoPorId(A(), fila!.id))!.archivos_borrados_en).not.toBeNull();
      await soloLosDeLasVisibles('sin archivos');
    });
  });

  describe('b) la tarea vence la fila mientras la subida está detenida antes de guardar', () => {
    it('a los 15:01 la tarea descarta la fila; la subida escribe los dos archivos y su borrado falla: la fila sigue DESCARTADA sin anotar y la tarea a los 30:01 borra los archivos y la anota', async () => {
      entreLaReservaYElGuardado(async () => {
        await ejecutarLimpieza(ctx, despues(15, 1));
        const [fila] = await filas();
        expect(fila!.estado, 'la tarea descartó la fila reservada').toBe('DESCARTADA');
        expect(fila!.archivos_borrados_en, 'a los 15:01 la tarea no anota el borrado de una DESCARTADA').toBeNull();
      }, true);

      const respuesta = await subir();

      expect(respuesta.status, 'la subida no termina visible').not.toBe(201);
      await despuesDeLaSubidaConElBorradoCaido();
    });
  });

  describe('c) el proceso muere después de escribir los archivos de una fila ya descartada', () => {
    it('los archivos están en el almacén con las claves de una DESCARTADA sin anotar: a los 29:59 la tarea no la anota y a los 30:01 los borra y la anota', async () => {
      const huerfana = await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'DESCARTADA',
        creadaEn: T0,
      });
      expect(archivos().sort(), 'control: los archivos están').toEqual(
        [huerfana.archivoClave, huerfana.miniaturaClave].sort(),
      );

      await ejecutarLimpieza(ctx, despues(29, 59));
      expect((await fotoPorId(A(), huerfana.id))!.archivos_borrados_en, 'a los 29:59 no se anota').toBeNull();

      await ejecutarLimpieza(ctx, despues(30, 1));

      expect((await fotoPorId(A(), huerfana.id))!.archivos_borrados_en).not.toBeNull();
      expect(archivos(), 'los dos archivos se borraron').toEqual([]);
    });

    it('041b, criterio 47: una DESCARTADA vieja no borra los de una PENDIENTE del mismo alumno', async () => {
      const pendiente = await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'PENDIENTE',
        creadaEn: T0,
      });
      await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'DESCARTADA',
        creadaEn: T0,
      });

      await ejecutarLimpieza(ctx, despues(30, 1));

      expect(archivos().sort()).toEqual([pendiente.archivoClave, pendiente.miniaturaClave].sort());
    });

    it('una DESCARTADA vieja con sus archivos no borra los de una VISIBLE del mismo alumno', async () => {
      const visible = await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        creadaEn: T0,
      });
      await sembrarFoto(ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'DESCARTADA',
        creadaEn: T0,
      });

      await ejecutarLimpieza(ctx, despues(30, 1));

      expect(archivos().sort()).toEqual([visible.archivoClave, visible.miniaturaClave].sort());
    });
  });

  describe('d) una subida cuyo guardado empieza a los 15:01 del creado_en', () => {
    /** Adelanta el reloj de la aplicación al confirmarse la transacción que reserva la fila (el `COMMIT` que sigue a un `INSERT` en `multimedia`). */
    function adelantarElRelojAlConfirmarLaReserva(instante: Date): void {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- se guarda para restaurarlo y para llamarlo con el `this` del cliente
      const original = pg.Client.prototype.query as unknown as (this: pg.Client, ...argumentos: unknown[]) => unknown;
      const conReserva = new WeakSet<object>();
      pg.Client.prototype.query = function (this: pg.Client, ...argumentos: unknown[]) {
        const primero = argumentos[0];
        const texto = typeof primero === 'string' ? primero : ((primero as { text?: string } | undefined)?.text ?? '');
        if (/\bINSERT\s+INTO\s+(?:"?public"?\.)?"?multimedia"?\b/i.test(texto)) conReserva.add(this);
        else if (/^\s*(?:ROLLBACK|ABORT)\b/i.test(texto)) conReserva.delete(this);
        else if (/^\s*(?:COMMIT|END)\b/i.test(texto) && conReserva.has(this)) {
          conReserva.delete(this);
          ctx.reloj.fijar(instante);
        }
        return original.apply(this, argumentos);
      } as unknown as typeof pg.Client.prototype.query;
      restaurarPg = () => {
        pg.Client.prototype.query = original as unknown as typeof pg.Client.prototype.query;
      };
    }

    it('no escribe ningún archivo y responde 500 ERROR_INTERNO; la fila no queda visible y la tarea a los 30:01 la deja DESCARTADA sin archivos', async () => {
      adelantarElRelojAlConfirmarLaReserva(despues(15, 1));

      const respuesta = await subir();
      restaurarPg?.();
      restaurarPg = undefined;

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
      expect(
        fallos.llamadas.filter((llamada) => llamada.operacion === 'guardar'),
        'el almacén no recibió ningún guardado',
      ).toEqual([]);
      expect(archivos(), 'no hay ningún archivo').toEqual([]);
      const [fila] = await filas();
      expect(fila, 'la reserva dejó su fila').toBeDefined();
      expect(['SUBIENDO', 'DESCARTADA']).toContain(fila!.estado);
      expect(fila!.creado_en.getTime(), 'la fila se reservó antes de adelantar el reloj').toBe(T0.getTime());

      await ejecutarLimpieza(ctx, despues(30, 1));

      expect((await fotoPorId(A(), fila!.id))!.estado).toBe('DESCARTADA');
      expect(archivos()).toEqual([]);
      await soloLosDeLasVisibles('ningún archivo de una fila no visible');
    });

    it('control: la misma subida a los 14:59 sí escribe y termina PENDIENTE (201)', async () => {
      await exigirModeloDe041b();
      adelantarElRelojAlConfirmarLaReserva(despues(14, 59));

      const respuesta = await subir();
      restaurarPg?.();
      restaurarPg = undefined;

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((await filas())[0]?.estado).toBe('PENDIENTE');
      expect(archivos()).toHaveLength(2);
    });
  });
});
