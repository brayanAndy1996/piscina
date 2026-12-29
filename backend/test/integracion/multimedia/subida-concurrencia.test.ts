// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 39 y 43): la subida de un entrenador termina en `PENDIENTE` (la revocación también la elimina y sus archivos se conservan mientras tanto); un cambio de horario ya no la rechaza y ese 404 se reemplaza por el del alumno que pasa a `INACTIVO` entre los dos pasos.)
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  cuerpoConsentimiento,
  ejecutarLimpieza,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  type FilaMultimedia,
  fotoPorId,
  leerConsentimientosDeImagen,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  rutaBorrar,
  rutaConsentimiento,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { AlmacenDeFallosDePrueba, lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 15 (crítico, RN-19, «Escrituras de usuarios de la academia» de 002): concurrencia y orden de bloqueos. Las escrituras siguen el orden de DT-8: `bloquearActorVigente` → la fila del alumno `FOR UPDATE` → «ahora» y M → alumno del entrenador o del administrador → filas de `multimedia` → escrituras. Pruebas deterministas, sin `40P01` ni 500:
//   - una subida a la vez que la revocación del consentimiento (criterio 24): si la revocación se confirma primero, la subida responde 409 `SIN_CONSENTIMIENTO_DE_IMAGEN`, su fila queda `DESCARTADA` y no queda foto visible; si la subida se confirma primero, la revocación la elimina;
//   - una subida del entrenador a la vez que un cambio de horario (010c) que saca al alumno de su clase: desde la 041b sube igual (201, `PENDIENTE`); si el alumno pasa a `INACTIVO` antes de la segunda transacción, 404 y `DESCARTADA`;
//   - una subida a la vez que el borrado de otra foto del mismo alumno, y dos borrados de la misma foto: terminan, con una sola auditoría por foto;
//   - una subida a la vez que la tarea de limpieza: la tarea no descarta una fila `SUBIENDO` de menos de 15 minutos.
// Cómo se prueba: (1) el orden entre los dos pasos de la subida se fija con el aviso que el almacén de prueba da en cada `guardar` (la prueba hace la otra operación por la API entre la reserva y la confirmación, con lo que el resultado no depende de los tiempos); (2) los cruces dentro de una misma transacción se fijan como el criterio 39 de la 010c y el 19 de la 013: la prueba retiene la
// fila del alumno (`SELECT … FOR UPDATE`), envía las dos operaciones una tras otra (cada una cuando la anterior ya quedó esperando), comprueba con `pg_locks` que las dos esperan y recién entonces suelta; una implementación que bloquee en otro orden forma un ciclo y termina en `40P01` (500).
// Lecturas estrictas elegidas: «sin `40P01`» es: ninguna respuesta 5xx, ningún texto con `40P01`, `deadlock` o `interbloqueo` (ni en las respuestas ni en el registro técnico) y ninguna línea de error en el registro; en los cruces con la retención, quien llega primero a la cola resuelve primero, pero el resultado de la subida (que tiene dos transacciones) puede ser cualquiera de los dos permitidos
// y lo que se exige es el invariante: nunca una foto `VISIBLE` después de la revocación, nunca una `VISIBLE` de un alumno que ya no es de E1 subida después del cambio, y los archivos del almacén son exactamente los de las filas `VISIBLE` (los de las demás se borran, con espera de hasta 3 segundos); la auditoría que se cuenta es la de `MULTIMEDIA_ELIMINADA`.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;

describe('subidas, revocaciones, cambios de horario, borrados y limpieza a la vez (criterio 15)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      nivelRegistro: 'trace',
      destinoRegistro: destino,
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
      apellidos: 'CarreraFotosZq',
    });
    await exigirFuncionalidadDe014(ctx);
    await exigirModeloDe041b();
    fallos.alGuardar = undefined;
    fallos.alBorrar = undefined;
    fallos.fallarGuardar = false;
    fallos.fallarBorrar = false;
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const errores = () =>
    lineasJson(lineas).filter((registro) => typeof registro['level'] === 'number' && registro['level'] >= 50);
  const subir = (cookie: string = sesiones.e1): Promise<Respuesta> =>
    subirMultimedia(ctx, alumno.alumnoId, { cookie, plazoMs: 25_000 });
  const revocar = (): Promise<Respuesta> =>
    ctx.http.post(rutaConsentimiento(alumno.alumnoId), cuerpoConsentimiento(false), { cookie: sesiones.secretaria });
  const horario = (): Promise<Respuesta> =>
    cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], {
      motivo: 'El alumno pidió otro horario',
    });
  const auditoriaDeBorrados = () => leerAuditoriaDeAcademia(A(), 'MULTIMEDIA_ELIMINADA');

  /** Entre la reserva y la confirmación (en el segundo `guardar`), hace `entremedio` y sigue. */
  const entreLosDosPasos = (entremedio: () => Promise<unknown>) => {
    let llamadas = 0;
    fallos.alGuardar = async () => {
      llamadas += 1;
      if (llamadas === 2) await entremedio();
    };
  };

  /** Sin interbloqueos, ni respuestas 5xx, ni líneas de error en el registro técnico. */
  function sinInterbloqueos(respuestas: readonly Respuesta[]): void {
    sinErroresDelServidor(respuestas);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    expect(errores(), 'ninguna operación registró un error').toEqual([]);
  }

  /** Las filas con foto confirmada: `VISIBLE` (la del administrador) o `PENDIENTE` (la de un entrenador, 041b). */
  const confirmada = (fila: FilaMultimedia): boolean => fila.estado === 'VISIBLE' || fila.estado === 'PENDIENTE';

  /** Los archivos del almacén son exactamente los de las filas confirmadas del alumno (los de las demás se borran). */
  async function archivosSonLosDeLasVisibles(nombre: string): Promise<void> {
    await vi.waitFor(
      async () => {
        const visibles = (await multimediaDe(A(), alumno.alumnoId))
          .filter(confirmada)
          .flatMap((fila) => [fila.archivo_clave, fila.miniatura_clave])
          .sort();
        expect(archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId).sort(), nombre).toEqual(visibles);
      },
      { timeout: 3000, interval: 25 },
    );
  }

  /** Retiene la fila del alumno, envía las operaciones en el orden pedido, comprueba que todas esperan y suelta. */
  async function cruce(enviar: readonly (() => Promise<Respuesta>)[]): Promise<Respuesta[]> {
    const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
      academiaId: A(),
      retener: retenerAlumno(A(), alumno.alumnoId),
      enviar,
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las operaciones debían quedar esperando lo que retuvo la prueba').toBe(true);
    sinInterbloqueos(resultados);
    return resultados;
  }

  describe('una subida a la vez que la revocación del consentimiento', () => {
    it('la revocación se confirma entre la reserva y la confirmación: la subida responde 409 SIN_CONSENTIMIENTO_DE_IMAGEN, su fila queda DESCARTADA y no queda ninguna foto visible ni archivo', async () => {
      let revocacion: Respuesta | undefined;
      entreLosDosPasos(async () => {
        revocacion = await revocar();
      });

      const subida = await subir();

      expect(revocacion?.status, revocacion?.texto.slice(0, 200)).toBe(201);
      expect([subida.status, codigoDe(subida)], subida.texto.slice(0, 200)).toEqual([
        409,
        'SIN_CONSENTIMIENTO_DE_IMAGEN',
      ]);
      const filas = await multimediaDe(A(), alumno.alumnoId);
      expect(filas.map((fila) => fila.estado)).toEqual(['DESCARTADA']);
      await archivosSonLosDeLasVisibles('no queda ningún archivo');
      expect((await leerConsentimientosDeImagen(A(), alumno.alumnoId)).at(-1)?.aceptado).toBe(false);
      sinInterbloqueos([subida]);
    });

    it('la subida se confirma primero: responde 201 y la revocación, que llega después, la elimina (con una sola auditoría) y borra sus archivos', async () => {
      const subida = await subir();
      expect(subida.status, subida.texto.slice(0, 200)).toBe(201);

      const revocacion = await revocar();

      expect(revocacion.status, revocacion.texto.slice(0, 200)).toBe(201);
      const filas = await multimediaDe(A(), alumno.alumnoId);
      expect(filas.map((fila) => fila.estado)).toEqual(['ELIMINADA']);
      expect(filas[0]?.eliminada_por).toBe(esc.e.secretariaA.id);
      await archivosSonLosDeLasVisibles('la revocación borró los archivos');
      sinInterbloqueos([subida, revocacion]);
    });

    it.each([
      ['la subida llega primero a la cola', true],
      ['la revocación llega primero a la cola', false],
    ])(
      'con la fila del alumno retenida y las dos esperando, %s: sin interbloqueo, la revocación es 201 y nunca queda una foto visible',
      async (_nombre, subidaPrimero) => {
        const resultados = await cruce(
          subidaPrimero ? [() => subir(), () => revocar()] : [() => revocar(), () => subir()],
        );

        const subida = subidaPrimero ? resultados[0]! : resultados[1]!;
        const revocacion = subidaPrimero ? resultados[1]! : resultados[0]!;
        expect(revocacion.status, revocacion.texto.slice(0, 200)).toBe(201);
        expect([201, 409], `la subida: ${subida.texto.slice(0, 200)}`).toContain(subida.status);
        if (subida.status === 409) expect(codigoDe(subida)).toBe('SIN_CONSENTIMIENTO_DE_IMAGEN');
        const filas = await multimediaDe(A(), alumno.alumnoId);
        expect(
          filas.filter((fila) => confirmada(fila) || fila.estado === 'SUBIENDO'),
          'ninguna foto visible, pendiente ni a medias después de la revocación',
        ).toEqual([]);
        await archivosSonLosDeLasVisibles('ningún archivo queda');
      },
    );
  });

  describe('una subida del entrenador a la vez que un cambio de horario que saca al alumno de su clase (041b: ya no la rechaza)', () => {
    it('el cambio se confirma antes de la segunda transacción: la subida responde 201 y queda PENDIENTE, con sus dos archivos', async () => {
      let cambio: Respuesta | undefined;
      entreLosDosPasos(async () => {
        cambio = await horario();
      });

      const subida = await subir();

      expect(cambio?.status, cambio?.texto.slice(0, 300)).toBe(200);
      expect(subida.status, subida.texto.slice(0, 200)).toBe(201);
      expect((await multimediaDe(A(), alumno.alumnoId)).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
      await archivosSonLosDeLasVisibles('los dos archivos de la pendiente');
      sinInterbloqueos([subida]);
    });

    it('el alumno pasa a INACTIVO antes de la segunda transacción: la subida responde 404 NO_ENCONTRADO, su fila queda DESCARTADA y no queda archivo', async () => {
      entreLosDosPasos(() =>
        ejecutarComo(
          'propietario',
          "UPDATE alumnos SET estado = 'INACTIVO' WHERE academia_id = $1::uuid AND id = $2::uuid",
          [A(), alumno.alumnoId],
          { academiaId: A() },
        ),
      );

      const subida = await subir();

      expect([subida.status, codigoDe(subida)], subida.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
      expect((await multimediaDe(A(), alumno.alumnoId)).map((fila) => fila.estado)).toEqual(['DESCARTADA']);
      await archivosSonLosDeLasVisibles('no queda ningún archivo');
      sinInterbloqueos([subida]);
    });

    it.each([
      ['la subida llega primero a la cola', true],
      ['el cambio llega primero a la cola', false],
    ])(
      'con la fila del alumno retenida y las dos esperando, %s: sin interbloqueo, el cambio es 200 y la subida es 201 (PENDIENTE, de E1)',
      async (_nombre, subidaPrimero) => {
        const resultados = await cruce(
          subidaPrimero ? [() => subir(), () => horario()] : [() => horario(), () => subir()],
        );

        const subida = subidaPrimero ? resultados[0]! : resultados[1]!;
        const cambio = subidaPrimero ? resultados[1]! : resultados[0]!;
        expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);
        expect(subida.status, subida.texto.slice(0, 200)).toBe(201);
        const filas = await multimediaDe(A(), alumno.alumnoId);
        expect(filas.map((fila) => [fila.estado, fila.subido_por])).toEqual([['PENDIENTE', esc.E1.id]]);
        await archivosSonLosDeLasVisibles('los archivos son los de la pendiente');
      },
    );
  });

  describe('una subida a la vez que borrados', () => {
    it('una subida y el borrado de otra foto del mismo alumno terminan (201 y 204), con una sola auditoría y la foto nueva visible', async () => {
      const otra = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });

      const [subida, borrado] = await cruce([
        () => subir(),
        () => pedirCrudo(ctx.app, 'DELETE', rutaBorrar(otra.id), { cookie: sesiones.e1 }),
      ]);

      expect(subida?.status, subida?.texto.slice(0, 200)).toBe(201);
      expect(borrado?.status, borrado?.texto.slice(0, 200)).toBe(204);
      expect((await fotoPorId(A(), otra.id))?.estado).toBe('ELIMINADA');
      const nuevas = (await multimediaDe(A(), alumno.alumnoId)).filter((fila) => fila.id !== otra.id);
      expect(nuevas.map((fila) => fila.estado)).toEqual(['PENDIENTE']);
      expect(await auditoriaDeBorrados()).toHaveLength(1);
      await archivosSonLosDeLasVisibles('los archivos son los de la foto nueva');
    });

    it.each([
      ['el administrador y E1 (autor)', 'admin', 'e1'],
      ['E1 dos veces (dos clics)', 'e1', 'e1'],
      ['el administrador dos veces', 'admin', 'admin'],
    ] as const)(
      'dos borrados de la misma foto a la vez (%s): uno es 204 y el otro 404 NO_ENCONTRADO, con una sola auditoría y la foto ELIMINADA una sola vez',
      async (_nombre, primero, segundo) => {
        const foto = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
        const borrar = (quien: 'admin' | 'e1') => () =>
          pedirCrudo(ctx.app, 'DELETE', rutaBorrar(foto.id), { cookie: sesiones[quien] });

        const [uno, dos] = await cruce([borrar(primero), borrar(segundo)]);

        expect(uno?.status, uno?.texto.slice(0, 200)).toBe(204);
        expect([dos?.status, codigoDe(dos!)], dos?.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
        expect(await auditoriaDeBorrados(), 'una sola auditoría por foto').toHaveLength(1);
        const despues = (await fotoPorId(A(), foto.id))!;
        expect(despues.estado).toBe('ELIMINADA');
        expect(despues.eliminada_por).toBe(primero === 'admin' ? esc.e.adminA.id : esc.E1.id);
        await archivosSonLosDeLasVisibles('los archivos de la foto borrada ya no están');
      },
    );
  });

  describe('una subida a la vez que la tarea de limpieza', () => {
    it('la tarea no descarta una fila SUBIENDO de menos de 15 minutos: con la tarea a los 14 minutos 59 segundos de la reserva, la fila sigue SUBIENDO, sus archivos siguen, y la subida termina en 201', async () => {
      const limpieza: { estadoDuranteLaTarea?: string; archivosDuranteLaTarea?: number } = {};
      entreLosDosPasos(async () => {
        await ejecutarLimpieza(ctx, new Date(AHORA_012.getTime() + 14 * 60_000 + 59_000));
        const [fila] = await multimediaDe(A(), alumno.alumnoId);
        limpieza.estadoDuranteLaTarea = fila?.estado;
        limpieza.archivosDuranteLaTarea = archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId).length;
      });

      const subida = await subir();

      expect(limpieza.estadoDuranteLaTarea, 'la tarea no tocó la fila reservada').toBe('SUBIENDO');
      expect(limpieza.archivosDuranteLaTarea, 'ni sus archivos').toBe(1);
      expect(subida.status, subida.texto.slice(0, 200)).toBe(201);
      expect((await multimediaDe(A(), alumno.alumnoId)).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
      await archivosSonLosDeLasVisibles('los dos archivos de la foto pendiente');
      sinInterbloqueos([subida]);
    });
  });
});
