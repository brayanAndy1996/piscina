// spec: 014-multimedia (pruebas protegidas)
// Ajustada por el ataque de la ronda 1 (criterio 33 y DT-27, aprobada por el orquestador el 30/11/2026): la vuelta de la tarea que anota `archivos_borrados_en` de una `DESCARTADA` pasa de 30 a 31 minutos después de la subida (el margen es de 30 minutos). No se quitó ni se debilitó nada más.
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 39 y 47): la confirmación deja `PENDIENTE` la foto de un entrenador y `VISIBLE` la del administrador, y la relectura incierta trata las dos como confirmadas; un cambio de horario ya no rechaza la subida y ese caso se reemplaza por el del alumno que pasa a `INACTIVO` mientras sube el entrenador.)
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { urlAppPruebas, urlPropietarioPruebas } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  ejecutarLimpieza,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  fotoPorId,
  idsDe,
  listaDe,
  galeriaDe,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaLista,
  rutaMiArchivo,
  rutaMiniatura,
  sembrarConsentimientoImagen,
  sembrarFoto,
  subirMultimedia,
  type FilaMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe } from '../../utilidades/escenario-panel';
import { AlmacenDeFallosDePrueba, lineasJson, TEXTO_DE_RUTA_EN_EL_ERROR } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { conUrlDeAppEnElProxy, ProxyPostgres } from '../../utilidades/proxy-postgres';
import { actualizarUsuario } from '../../utilidades/usuarios';

// Criterio 14 (crítico, RNF-05; «Archivos (005b)» de `docs/arquitectura.md`), ningún archivo servible sin su fila visible: la subida va en dos pasos (DT-7): una transacción reserva la fila `SUBIENDO` con las claves; después se guardan los dos archivos; otra transacción vuelve a comprobar (actor, alumno, consentimiento) y la pasa a `VISIBLE`.
// Inyectando fallos: si guardar un archivo falla, 500 `ERROR_INTERNO` sin datos del archivo, la fila queda `DESCARTADA` (o la descarta la tarea) y no queda ningún archivo con su clave al terminar la tarea; si la segunda transacción la rechaza ella misma (401, 404, 409), la fila queda `DESCARTADA` y los dos archivos se borran; si la segunda transacción falla sin saberse si se
// confirmó, se relee el estado con `FOR SHARE` y espera máxima (como el criterio 61 de 005): `VISIBLE`, 201; `SUBIENDO`, se descarta y 500; si la relectura falla, no se borra nada y la tarea decide después; con el proceso muerto entre los dos pasos, la fila `SUBIENDO` nunca se sirve y la tarea la descarta y borra sus archivos (criterio 25). En ningún caso una
// ruta de archivo sirve bytes de una fila que no está `VISIBLE`.
// Cómo se prueba (como el criterio 61 de 005 y el 25 de 008): el almacén de prueba (`AlmacenDeFallosDePrueba`) falla donde la prueba diga y avisa en cada `guardar` (antes de delegar), con lo que se cambia el mundo entre el paso 1 y el paso 2 (un cambio de horario por la API, una revocación, el usuario desactivado, el alumno inactivo); el proxy TCP de `proxy-postgres.ts` corta la
// conexión en la transacción de confirmación (marcada por el `UPDATE` de `multimedia` que cambia `estado`) y retiene su `COMMIT` con `pg_blocking_pids`. Lecturas estrictas elegidas: «la tarea» es `LimpiezaMultimediaService.limpiar(ahora)` con el reloj 31 minutos después de la subida; los archivos que «se borran» se esperan hasta 3 segundos (el borrado va después del `COMMIT` y la respuesta puede
// salir antes); «sin datos del archivo» es que ni la respuesta ni el registro técnico llevan el texto del error del almacén, `academias/`, las claves ni el id de la fila; «ningún archivo servible» se comprueba pidiendo los dos archivos con el administrador, E1 y el alumno mientras la fila no está `VISIBLE`; la espera máxima de la relectura (b3 por `lock_timeout`) no se repite aquí.

const LIMITE_DE_SEGURIDAD_MS = 15_000;
const pausa = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

/** Observa una promesa sin consumirla: `terminada()` dice si ya se resolvió o rechazó. */
function observar<T>(promesa: Promise<T>): { terminada: () => boolean; resultado: Promise<T> } {
  let terminada = false;
  const resultado = promesa.finally(() => {
    terminada = true;
  });
  resultado.catch(() => undefined);
  return { terminada: () => terminada, resultado };
}

describe('la subida en dos pasos: ningún archivo servible sin su fila visible (criterio 14)', () => {
  let proxy: ProxyPostgres | undefined;
  let ctx: AppCarnet | undefined;
  let fallos: AlmacenDeFallosDePrueba | undefined;
  let vigia: pg.Client | undefined;
  let lineas: string[] = [];
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  const banco = () => {
    if (!proxy || !ctx || !fallos || !vigia) throw new Error('La aplicación de la prueba no se levantó.');
    return { proxy, ctx, fallos, vigia };
  };

  beforeAll(async () => {
    const destinoDeRegistro = crearDestinoDeRegistro();
    lineas = destinoDeRegistro.lineas;
    try {
      proxy = await ProxyPostgres.iniciar(urlAppPruebas(), {
        marca: /\bUPDATE\s+(?:ONLY\s+)?(?:"?public"?\.)?"?multimedia"?\b[\s\S]*\bestado\b/i,
      });
      const elProxy = proxy;
      ctx = await conUrlDeAppEnElProxy(elProxy, () =>
        crearAppCarnet({
          nivelRegistro: 'trace',
          destinoRegistro: destinoDeRegistro.destino,
          envolverAlmacen: (real) => {
            fallos = new AlmacenDeFallosDePrueba(real);
            return fallos;
          },
        }),
      );
      if (!fallos) throw new Error('No se pudo envolver el almacén de la prueba.');
      vigia = new pg.Client({ connectionString: urlPropietarioPruebas() });
      await vigia.connect();
    } catch (error) {
      await vigia?.end().catch(() => undefined);
      await ctx?.cerrarTodo().catch(() => undefined);
      await proxy?.cerrar();
      throw error;
    }
  }, 60_000);

  beforeEach(async () => {
    const b = banco();
    b.proxy.restablecer();
    b.proxy.reiniciarContador();
    esc = await prepararEscenarioDeMultimedia(b.ctx);
    sesiones = sesionesDe012(b.ctx, esc);
    alumno = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id],
      plan: esc.planUno,
      clasesTotales: 4,
      nombres: 'Ana',
      apellidos: 'DosPasosZq',
    });
    await exigirFuncionalidadDe014(b.ctx);
    await exigirModeloDe041b();
    b.fallos.fallarGuardar = false;
    b.fallos.fallarBorrar = false;
    b.fallos.alGuardar = undefined;
    b.fallos.alBorrar = undefined;
    b.fallos.llamadas.length = 0;
    lineas.length = 0;
  });

  afterEach(async () => {
    // Nunca queda una conexión retenida abierta, tampoco si la prueba falló a medias.
    if (fallos) fallos.alGuardar = undefined;
    proxy?.desarmar();
    if (proxy && proxy.pidRetenido !== null) await proxy.descartar().catch(() => undefined);
  });

  afterAll(async () => {
    try {
      proxy?.restablecer();
      await vigia?.end().catch(() => undefined);
      await ctx?.cerrarTodo();
    } finally {
      await proxy?.cerrar();
    }
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Utilidades
  // -------------------------------------------------------------------------------------------------------------------

  const A = () => esc.e.A.id;
  const subir = (cookie: string = sesiones.e1, plazoMs = 25_000) =>
    subirMultimedia(banco().ctx, alumno.alumnoId, { cookie, plazoMs });
  const filas = (): Promise<FilaMultimedia[]> => multimediaDe(A(), alumno.alumnoId);
  const archivos = (): string[] => archivosDeMultimedia(banco().ctx.raiz, A());
  /** Espera (hasta 3 segundos) a que ya no quede ningún archivo de multimedia en el almacén. */
  const sinArchivos = async (nombre: string): Promise<void> => {
    await vi.waitFor(() => expect(archivos(), nombre).toEqual([]), { timeout: 3000, interval: 25 });
  };
  /** La tarea, 31 minutos después de la subida (el reloj de la aplicación está en `AHORA_012`): pasado el margen de 30 minutos del criterio 33, que es cuando anota `archivos_borrados_en` de una `DESCARTADA`. */
  const unaVueltaDeLaTarea = () => ejecutarLimpieza(banco().ctx, enLima('2026-11-15', '10:31:00.000'));

  /**
   * Ninguna de las dos rutas de archivo (con el administrador, la secretaria, E1 y el alumno) sirve bytes de la fila: todas responden 404. Con la cuenta de E1 desactivada
   * (`e1Desactivado`), la sesión de E1 ya no vale (002): responde 401 NO_AUTENTICADO, también sin bytes del archivo; los demás siguen con 404.
   */
  async function nadieLaSirve(id: string, nombre: string, opciones: { e1Desactivado?: boolean } = {}): Promise<void> {
    const c = banco().ctx;
    for (const [quien, cookie] of [
      ['administrador', sesiones.admin],
      ['secretaria', sesiones.secretaria],
      ['E1', sesiones.e1],
    ] as const) {
      for (const ruta of [rutaArchivo(id), rutaMiniatura(id)]) {
        const respuesta = await c.http.get(ruta, { cookie });
        const esperado = quien === 'E1' && opciones.e1Desactivado ? [401, 'NO_AUTENTICADO'] : [404, 'NO_ENCONTRADO'];
        expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${quien} ${ruta}`).toEqual(esperado);
        expect(
          respuesta.headers.get('content-type') ?? '',
          `${nombre}: ${quien} ${ruta} no sirve una imagen`,
        ).not.toMatch(/^image\//);
      }
    }
    for (const ruta of [rutaMiArchivo(id), `/api/mi-panel/multimedia/${id}/miniatura`]) {
      const respuesta = await c.http.get(ruta, { cookie: alumno.cookie });
      expect([respuesta.status, codigoDe(respuesta)], `${nombre}: el alumno ${ruta}`).toEqual([404, 'NO_ENCONTRADO']);
    }
  }

  /** Lo que ningún fallo puede dejar: bytes del error del almacén, claves o rutas, en la respuesta o en el registro técnico. */
  function sinDatosDelArchivo(texto: string, fila: FilaMultimedia | undefined, nombre: string): void {
    // Las claves del almacén llevan `/multimedia/foto-` y `/multimedia/miniatura-`; la dirección de la petición (`/api/multimedia/…`) sí sale en el registro técnico.
    const prohibidos = [TEXTO_DE_RUTA_EN_EL_ERROR, 'academias/', '/multimedia/foto-', '/multimedia/miniatura-'];
    if (fila) prohibidos.push(fila.archivo_clave, fila.miniatura_clave, fila.id);
    for (const prohibido of prohibidos) expect(texto, `${nombre} lleva «${prohibido}»`).not.toContain(prohibido);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Guardar un archivo falla
  // -------------------------------------------------------------------------------------------------------------------

  describe('si guardar un archivo falla', () => {
    it('la foto: 500 ERROR_INTERNO sin datos del archivo; la fila nunca queda VISIBLE, no sirve nada, y al terminar la tarea no queda ningún archivo y la fila es DESCARTADA', async () => {
      banco().fallos.fallarGuardar = true;

      const respuesta = await subir();

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([500, 'ERROR_INTERNO']);
      const [fila] = await filas();
      expect(fila, 'la reserva dejó su fila').toBeDefined();
      expect(['SUBIENDO', 'DESCARTADA'], 'nunca VISIBLE').toContain(fila!.estado);
      sinDatosDelArchivo(respuesta.texto, fila, 'la respuesta');
      sinDatosDelArchivo(lineas.join('\n'), fila, 'el registro técnico');
      await nadieLaSirve(fila!.id, 'con la foto sin guardar');

      banco().fallos.fallarGuardar = false;
      await unaVueltaDeLaTarea();

      expect((await fotoPorId(A(), fila!.id))?.estado).toBe('DESCARTADA');
      await sinArchivos('al terminar la tarea no queda ningún archivo');
      expect((await fotoPorId(A(), fila!.id))?.archivos_borrados_en, 'la tarea dejó anotado el borrado').not.toBeNull();
      expect(
        listaDe(await banco().ctx.http.get(rutaLista(alumno.alumnoId), { cookie: sesiones.admin })).multimedia,
      ).toEqual([]);
    });

    it('la miniatura (la foto ya quedó guardada): 500, y la foto huérfana se borra (de inmediato o con la tarea) sin dejar ningún archivo con su clave', async () => {
      let llamadas = 0;
      banco().fallos.alGuardar = () => {
        llamadas += 1;
        if (llamadas === 2) throw new Error(`No se pudo guardar ${TEXTO_DE_RUTA_EN_EL_ERROR}`);
        return Promise.resolve();
      };

      const respuesta = await subir();

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([500, 'ERROR_INTERNO']);
      const [fila] = await filas();
      expect(['SUBIENDO', 'DESCARTADA']).toContain(fila!.estado);
      sinDatosDelArchivo(respuesta.texto, fila, 'la respuesta');
      await nadieLaSirve(fila!.id, 'con la miniatura sin guardar');

      banco().fallos.alGuardar = undefined;
      await unaVueltaDeLaTarea();

      expect((await fotoPorId(A(), fila!.id))?.estado).toBe('DESCARTADA');
      await sinArchivos('la foto huérfana se borró');
    });

    it('si además falla el borrado de la foto huérfana, la respuesta no cambia (500) y la tarea la borra en la vuelta siguiente', async () => {
      let llamadas = 0;
      banco().fallos.alGuardar = () => {
        llamadas += 1;
        if (llamadas === 2) throw new Error('No se pudo guardar la miniatura');
        return Promise.resolve();
      };
      banco().fallos.fallarBorrar = true;

      const respuesta = await subir();

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([500, 'ERROR_INTERNO']);
      const [fila] = await filas();
      await nadieLaSirve(fila!.id, 'con el borrado caído');

      banco().fallos.alGuardar = undefined;
      banco().fallos.fallarBorrar = false;
      await unaVueltaDeLaTarea();

      await sinArchivos('la tarea borró lo que quedó');
      const despues = (await fotoPorId(A(), fila!.id))!;
      expect(despues.estado).toBe('DESCARTADA');
      expect(despues.archivos_borrados_en).not.toBeNull();
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Entre los dos pasos
  // -------------------------------------------------------------------------------------------------------------------

  describe('entre la reserva y la confirmación', () => {
    it('mientras la fila está SUBIENDO (con la foto ya guardada), nadie la lista ni la sirve, ni siquiera el administrador ni el alumno; después se confirma (201)', async () => {
      const b = banco();
      let llamadas = 0;
      const vistas: {
        estado: string;
        archivosAlMomento: number;
        respuestas: [number, unknown][];
        lista: string[];
        galeria: string[];
      }[] = [];
      b.fallos.alGuardar = async () => {
        llamadas += 1;
        if (llamadas !== 2) return;
        const [fila] = await filas();
        const pedidas = await Promise.all(
          [
            [rutaArchivo(fila!.id), sesiones.admin],
            [rutaMiniatura(fila!.id), sesiones.admin],
            [rutaArchivo(fila!.id), sesiones.e1],
            [rutaMiArchivo(fila!.id), alumno.cookie],
            [rutaArchivo(fila!.id), sesiones.secretaria],
          ].map(([ruta, cookie]) => b.ctx.http.get(ruta as string, { cookie: cookie as string })),
        );
        const lista = listaDe(await b.ctx.http.get(rutaLista(alumno.alumnoId), { cookie: sesiones.admin }));
        const galeria = galeriaDe(await b.ctx.http.get(RUTA_MI_GALERIA, { cookie: alumno.cookie }));
        vistas.push({
          estado: fila!.estado,
          archivosAlMomento: archivos().length,
          respuestas: pedidas.map((r) => [r.status, codigoDe(r)]),
          lista: idsDe(lista),
          galeria: idsDe(galeria),
        });
      };

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(201);
      expect(vistas).toHaveLength(1);
      expect(vistas[0]).toEqual({
        estado: 'SUBIENDO',
        archivosAlMomento: 1,
        respuestas: [
          [404, 'NO_ENCONTRADO'],
          [404, 'NO_ENCONTRADO'],
          [404, 'NO_ENCONTRADO'],
          [404, 'NO_ENCONTRADO'],
          [404, 'NO_ENCONTRADO'],
        ],
        lista: [],
        galeria: [],
      });
      expect((await filas())[0]?.estado).toBe('PENDIENTE');
      expect(archivos()).toHaveLength(2);
    });

    it('041b, criterio 39: un cambio de horario que saca al alumno de la clase de E1 entre los dos pasos ya no la rechaza: 201 y PENDIENTE, con sus dos archivos', async () => {
      const b = banco();
      let llamadas = 0;
      b.fallos.alGuardar = async () => {
        llamadas += 1;
        if (llamadas !== 2) return;
        const cambio = await cambiarHorario(b.ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], {
          motivo: 'El alumno pidió otro horario',
        });
        expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);
      };

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(201);
      expect((await filas()).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
      expect(archivos()).toHaveLength(2);
    });

    type Cambio = {
      nombre: string;
      cookie: () => string;
      estado: number;
      codigo: string;
      /** Cambia el mundo después de guardar el primer archivo y antes de la confirmación. */
      cambiar: () => Promise<unknown>;
    };

    const CAMBIOS: Cambio[] = [
      {
        nombre: 'el alumno pasa a INACTIVO mientras sube E1 (ya no es visible)',
        cookie: () => sesiones.e1,
        estado: 404,
        codigo: 'NO_ENCONTRADO',
        cambiar: () => cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' }),
      },
      {
        nombre: 'recepción registra la revocación del consentimiento de imagen',
        cookie: () => sesiones.e1,
        estado: 409,
        codigo: 'SIN_CONSENTIMIENTO_DE_IMAGEN',
        cambiar: () =>
          sembrarConsentimientoImagen(alumno, {
            origen: 'RECEPCION',
            registradoPor: esc.e.secretariaA.id,
            aceptado: false,
            aceptadoEn: AHORA_012,
          }),
      },
      {
        nombre: 'el administrador revoca el consentimiento de imagen mientras sube el administrador',
        cookie: () => sesiones.admin,
        estado: 409,
        codigo: 'SIN_CONSENTIMIENTO_DE_IMAGEN',
        cambiar: () =>
          sembrarConsentimientoImagen(alumno, {
            origen: 'RECEPCION',
            registradoPor: esc.e.adminA.id,
            aceptado: false,
            aceptadoEn: AHORA_012,
          }),
      },
      {
        nombre: 'se desactiva la cuenta de E1',
        cookie: () => sesiones.e1,
        estado: 401,
        codigo: 'NO_AUTENTICADO',
        cambiar: () => actualizarUsuario(A(), esc.E1.id, { estado: 'INACTIVO' }),
      },
      {
        nombre: 'el alumno pasa a INACTIVO mientras sube el administrador',
        cookie: () => sesiones.admin,
        estado: 409,
        codigo: 'ALUMNO_INACTIVO',
        cambiar: () => cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' }),
      },
    ];

    it.each(CAMBIOS)(
      'si la segunda transacción la rechaza ella misma porque $nombre: $estado $codigo, la fila queda DESCARTADA y los dos archivos se borran',
      async (caso) => {
        const b = banco();
        let llamadas = 0;
        b.fallos.alGuardar = async () => {
          llamadas += 1;
          if (llamadas === 2) await caso.cambiar();
        };

        const respuesta = await subirMultimedia(b.ctx, alumno.alumnoId, { cookie: caso.cookie(), plazoMs: 25_000 });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          caso.estado,
          caso.codigo,
        ]);
        const [fila] = await filas();
        expect(fila, 'la reserva dejó su fila').toBeDefined();
        expect(fila!.estado).toBe('DESCARTADA');
        await sinArchivos('los dos archivos se borran');
        await nadieLaSirve(fila!.id, caso.nombre, { e1Desactivado: caso.estado === 401 });
        sinDatosDelArchivo(respuesta.texto, fila, 'la respuesta');
        expect(
          (await filas()).filter((f) => f.estado === 'VISIBLE' || f.estado === 'PENDIENTE'),
          'no queda ninguna foto visible ni pendiente',
        ).toEqual([]);
      },
    );
  });

  // -------------------------------------------------------------------------------------------------------------------
  // La confirmación incierta (el proxy corta la conexión de la segunda transacción)
  // -------------------------------------------------------------------------------------------------------------------

  describe('si la segunda transacción falla sin saberse si se confirmó', () => {
    /** Arma el proxy desde el segundo `guardar` del almacén: antes de la transacción de confirmación. */
    const armarAlGuardarLaMiniatura = (
      modo: 'cortarTrasCommit' | 'cortarAntesDelCommit' | 'caer' | 'retenerCommit',
    ) => {
      let llamadas = 0;
      banco().fallos.alGuardar = () => {
        llamadas += 1;
        if (llamadas === 2) banco().proxy.armar(modo);
        return Promise.resolve();
      };
    };
    const desarmar = () => {
      banco().fallos.alGuardar = undefined;
      banco().proxy.desarmar();
    };

    it('041b, criterio 39: cortarTrasCommit con la subida del administrador: la relectura ve VISIBLE y responde 201, con él como quien resolvió', async () => {
      armarAlGuardarLaMiniatura('cortarTrasCommit');

      const respuesta = await subir(sesiones.admin);
      desarmar();

      expect(banco().proxy.cortes).toBe(1);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((await filas())[0]).toMatchObject({ estado: 'VISIBLE', resuelta_por: esc.e.adminA.id });
      expect(archivos()).toHaveLength(2);
    });

    it('cortarTrasCommit (la base confirmó y la API no se entera): la relectura ve PENDIENTE y responde 201 con la foto; la fila es PENDIENTE y sus dos archivos existen y se sirven', async () => {
      armarAlGuardarLaMiniatura('cortarTrasCommit');

      const respuesta = await subir();
      desarmar();

      expect(banco().proxy.cortes, 'el proxy debía cortar una vez en el COMMIT de la confirmación').toBe(1);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      const [fila] = await filas();
      expect(fila!.estado).toBe('PENDIENTE');
      expect((respuesta.body as { multimedia: { id: string } }).multimedia.id).toBe(fila!.id);
      expect(archivos()).toHaveLength(2);
      const servida = await banco().ctx.http.get(rutaArchivo(fila!.id), { cookie: sesiones.admin });
      expect(servida.status).toBe(200);
      expect(await filas()).toHaveLength(1);
    });

    it('cortarAntesDelCommit (la base revirtió): la relectura ve SUBIENDO, la descarta y borra los dos archivos; responde 500 ERROR_INTERNO', async () => {
      armarAlGuardarLaMiniatura('cortarAntesDelCommit');

      const respuesta = await subir();
      desarmar();

      expect(banco().proxy.cortes).toBe(1);
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
      const [fila] = await filas();
      expect(fila!.estado).toBe('DESCARTADA');
      await sinArchivos('los dos archivos se borran');
      await nadieLaSirve(fila!.id, 'con la confirmación revertida');
      sinDatosDelArchivo(respuesta.texto, fila, 'la respuesta');
    });

    it('caer (la base confirmó y la relectura también falla): 500, no se borra ningún archivo y, cuando la base vuelve, la fila (PENDIENTE si se confirmó) tiene sus dos archivos', async () => {
      armarAlGuardarLaMiniatura('caer');

      const respuesta = await subir();
      desarmar();
      const archivosAlResponder = archivos();
      banco().proxy.restablecer();

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
      expect(archivosAlResponder, 'si la relectura falla, no se borra nada').toHaveLength(2);
      const [fila] = await filas();
      expect(['PENDIENTE', 'SUBIENDO']).toContain(fila!.estado);
      if (fila!.estado === 'PENDIENTE') {
        const servida = await banco().ctx.http.get(rutaArchivo(fila!.id), { cookie: sesiones.admin });
        expect(servida.status, 'una fila PENDIENTE tiene sus dos archivos').toBe(200);
      } else {
        await nadieLaSirve(fila!.id, 'SUBIENDO con la base caída');
        await unaVueltaDeLaTarea();
        expect((await fotoPorId(A(), fila!.id))?.estado, 'la tarea decide después').toBe('DESCARTADA');
        await sinArchivos('la tarea borró los archivos');
      }
      expect(await filas()).toHaveLength(1);
    });

    /** Sube con el `COMMIT` de la confirmación retenido; con `pg_blocking_pids` espera a que la relectura quede bloqueada y entonces libera o descarta. */
    async function subirConCommitRetenido(accion: 'liberar' | 'descartar') {
      const b = banco();
      armarAlGuardarLaMiniatura('retenerCommit');
      const peticion = observar(subir());
      let esperoElBloqueo = false;
      const limite = Date.now() + LIMITE_DE_SEGURIDAD_MS;
      let limiteAlcanzado = false;
      while (!peticion.terminada()) {
        const pid = b.proxy.pidRetenido;
        if (pid !== null) {
          const { rows } = await b.vigia.query(
            'SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))',
            [pid],
          );
          if (rows.length > 0) {
            esperoElBloqueo = true;
            break;
          }
        }
        if (Date.now() > limite) {
          limiteAlcanzado = true;
          break;
        }
        await pausa(5);
      }
      desarmar();
      if (b.proxy.pidRetenido !== null) {
        if (accion === 'liberar') await b.proxy.liberar();
        else await b.proxy.descartar();
      }
      if (limiteAlcanzado)
        throw new Error(
          'Límite de seguridad: la subida ni respondió ni quedó esperando el bloqueo de la transacción retenida.',
        );
      return { respuesta: await peticion.resultado, esperoElBloqueo };
    }

    it('retenerCommit y luego se libera: la relectura espera el bloqueo, ve PENDIENTE y responde 201', async () => {
      const { respuesta, esperoElBloqueo } = await subirConCommitRetenido('liberar');

      expect(esperoElBloqueo, 'la relectura debía quedar esperando la transacción retenida').toBe(true);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((await filas())[0]?.estado).toBe('PENDIENTE');
      expect(archivos()).toHaveLength(2);
    });

    it('retenerCommit y luego se descarta: la relectura ve SUBIENDO, la descarta y borra los archivos; responde 500', async () => {
      const { respuesta, esperoElBloqueo } = await subirConCommitRetenido('descartar');

      expect(esperoElBloqueo, 'la relectura debía quedar esperando la transacción retenida').toBe(true);
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
      const [fila] = await filas();
      expect(fila!.estado).toBe('DESCARTADA');
      await sinArchivos('los dos archivos se borran');
    });

    it('el registro técnico de una confirmación incierta no lleva claves, rutas, el id de la foto, el nombre del alumno ni el DNI', async () => {
      armarAlGuardarLaMiniatura('cortarTrasCommit');

      await subir();
      desarmar();

      const [fila] = await filas();
      await esperarHasta(() => lineasJson(lineas).length > 0);
      const texto = lineas.join('\n');
      for (const prohibido of [fila!.archivo_clave, fila!.miniatura_clave, 'academias/', alumno.dni, 'DosPasosZq']) {
        expect(texto, `el registro lleva «${prohibido}»`).not.toContain(prohibido);
      }
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  // El proceso muerto entre los dos pasos
  // -------------------------------------------------------------------------------------------------------------------

  describe('con el proceso muerto entre los dos pasos', () => {
    it('una fila SUBIENDO con sus archivos guardados nunca se sirve (ni lista) y la tarea la descarta y borra sus archivos, también los de otra fila VISIBLE de la misma academia no se tocan', async () => {
      const huerfana = await sembrarFoto(banco().ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'SUBIENDO',
        creadaEn: new Date(AHORA_012.getTime() - 20 * 60_000),
      });
      const visible = await sembrarFoto(banco().ctx, {
        academiaId: A(),
        alumnoId: alumno.alumnoId,
        subidoPor: esc.E1.id,
      });
      expect(archivos()).toHaveLength(4);

      await nadieLaSirve(huerfana.id, 'proceso muerto');
      const lista = listaDe(await banco().ctx.http.get(rutaLista(alumno.alumnoId), { cookie: sesiones.admin }));
      expect(idsDe(lista)).toEqual([visible.id]);
      await unaVueltaDeLaTarea();

      expect((await fotoPorId(A(), huerfana.id))?.estado).toBe('DESCARTADA');
      expect((await fotoPorId(A(), visible.id))?.estado).toBe('VISIBLE');
      await vi.waitFor(() => expect(archivos().sort()).toEqual([visible.archivoClave, visible.miniaturaClave].sort()), {
        timeout: 3000,
        interval: 25,
      });
    });
  });
});
