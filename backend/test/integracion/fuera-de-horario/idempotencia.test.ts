// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 045a (spec 045-clases-extra, criterio 18 y «Pruebas protegidas existentes que cambian»: 020, criterio 10; D-43 punto 15, aprobada por Bryan el 26/12/2026): el registro posterior con clave nueva de su clase, a otra hora que la autorizada, responde 201. No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AlumnoDeAsistencia,
  en,
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
  marcar,
} from '../../utilidades/escenario-asistencia';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDe, resumen, sinErroresDelServidor } from '../../utilidades/escenario-clases-particulares';
import {
  cuerpoPosterior,
  filaInasistenciaValida,
  inasistenciasDe,
  insertarInasistencia,
  RUTA_ASISTENCIA_POSTERIOR,
} from '../../utilidades/escenario-faltas';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { conRetencion } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import {
  ACCION_AUTORIZADA,
  AHORA_020,
  autorizadasDe,
  autorizar,
  crearAlumno020,
  type Escenario020,
  fotoDeLasTablas,
  INTERBLOQUEO,
  LUNES_14,
  ocuparClase,
  prepararEscenarioDe020,
  resultadoDe020,
  retenerMatricula,
  usadasDe,
} from './ayudantes';

// Criterio 10 (crítico, CLAUDE.md «idempotentes»): la clave es por academia. Repetir el mismo intento (la clave ya registró una autorizada del mismo alumno y de la misma clase C, con `registro_posterior = false`) responde 200 con la misma asistencia y `repetida: true`, sin descontar, cubrir ni auditar otra vez; `fueraDeHorario.autorizadoPor` es el `registrado_por` de esa fila y
// `nivelDistinto` se calcula con el nivel actual del alumno. Cualquier otro uso de la clave (otro alumno, otra clase, una asistencia `NORMAL`, `RECUPERACION` o posterior) responde 409 `CLAVE_YA_USADA` sin datos de la asistencia ajena. Dos peticiones a la vez con la misma clave: la segunda espera en la matrícula, vuelve a mirar la clave y responde 200. Dos claves distintas para el mismo alumno: una autoriza y la otra
// responde `ASISTENCIA_YA_REGISTRADA`. Un choque con `asistencias_una_por_hora_key` (045a) o con la restricción de la clave se reintenta como en el marcado y termina en esas respuestas, nunca en 500.
// Criterio 24 (crítico, criterio 13 de 009): en `MarcadoService.repetir`, una clave que ya registró una `FUERA_HORARIO` responde 409 `CLAVE_YA_USADA` en `/qr`, `/manual` y `/posterior`, aunque sea del mismo alumno (hoy respondería 200 con la autorizada).
// Lecturas estrictas elegidas: (1) la repetición mira la clave antes de decidir (pasos 4 y 6 del orden de bloqueos): responde 200 aunque ahora la clase ya terminó, no quede cupo o el alumno ya no tenga clases; (2) la repetición no depende del método: la misma clave, alumno y clase por QR y después por `alumnoId` es el mismo intento; (3) el permiso se comprueba antes que la clave: un entrenador que repite la clave recibe 403;
// (4) la repetición lleva la hora y el estado de la fila original, no los del momento de repetir; (5) «dos claves distintas a la vez» se prueba con la matrícula retenida y las dos peticiones en orden de llegada: gana la primera; (6) el choque de las restricciones se prueba con varias peticiones a la vez (no determinista en el orden, sí en el resultado: una sola autorizada, el resto 200 repetida o 409 `ASISTENCIA_YA_REGISTRADA`),
// sin 5xx ni interbloqueo en la respuesta ni en el registro técnico.

describe('la idempotencia de la autorización fuera de horario (criterios 10 y 24)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
    alumno = await crearAlumno020(ctx, esc);
    cookies = en(ctx, esc, AHORA_020);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const C = () => esc.lunes19.id;
  const auditoria = () => leerAuditoriaDeAcademia(A(), ACCION_AUTORIZADA);
  const sinInterbloqueo = (respuestas: readonly { status: number; texto: string }[]) => {
    sinErroresDelServidor(respuestas);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    const errores = lineasJson(lineas).filter(
      (registro) => typeof registro['level'] === 'number' && registro['level'] >= 50,
    );
    expect(errores, 'ninguna línea de nivel de error').toEqual([]);
  };

  describe('repetir el mismo intento (criterio 10)', () => {
    it('la misma clave, alumno y clase responde 200 con la misma asistencia y repetida true, sin descontar ni auditar otra vez ni escribir nada', async () => {
      const clave = randomUUID();
      const primera = resultadoDe020(
        await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }),
      );
      const antes = await fotoDeLasTablas(esc);

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

      const repetida = resultadoDe020(respuesta, 200);
      expect(repetida.repetida).toBe(true);
      expect(repetida.asistencia).toEqual(primera.asistencia);
      expect(repetida.clase).toEqual(primera.clase);
      expect(repetida.alumno.id).toBe(alumno.alumnoId);
      expect(repetida.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      expect(await fotoDeLasTablas(esc), 'la repetición no escribe nada').toEqual(antes);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
      expect(await auditoria()).toHaveLength(1);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('autorizadoPor es quien registró la fila (no quien repite) y la hora y el estado son los de la fila original, aunque se repita más tarde y con otra sesión', async () => {
      const clave = randomUUID();
      const primera = resultadoDe020(
        await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }),
      );
      const masTarde = en(ctx, esc, enLima(LUNES_14, '19:50'));

      const repetida = resultadoDe020(
        await autorizar(ctx, masTarde.admin, alumno, C(), 'QR', { claveIdempotencia: clave }),
        200,
      );

      expect(repetida.fueraDeHorario.autorizadoPor).toEqual({
        nombres: esc.e.secretariaA.nombres,
        apellidos: esc.e.secretariaA.apellidos,
      });
      expect(repetida.asistencia.horaLlegada).toBe('19:30');
      expect(repetida.asistencia.llegadaEn).toBe(primera.asistencia.llegadaEn);
    });

    it('nivelDistinto se calcula con el nivel actual del alumno: si sube a INTERMEDIO entre el intento y la repetición, pasa de false a true en la repetición', async () => {
      const clave = randomUUID();
      const primera = resultadoDe020(
        await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }),
      );
      await cambiarAlumno(A(), alumno.alumnoId, { nivel: 'INTERMEDIO' });

      const repetida = resultadoDe020(
        await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }),
        200,
      );

      expect(primera.fueraDeHorario.nivelDistinto).toBe(false);
      expect(repetida.fueraDeHorario.nivelDistinto).toBe(true);
    });

    it('la repetición responde 200 aunque ya terminó la clase, no quede cupo ni clases al alumno (la clave se mira antes de decidir)', async () => {
      await ocuparClase(esc, C(), 18);
      const clave = randomUUID();
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }));
      await ocuparClase(esc, C(), 1);
      const tarde = en(ctx, esc, enLima(LUNES_14, '20:30'));

      const respuesta = await autorizar(ctx, tarde.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

      expect(resultadoDe020(respuesta, 200).repetida).toBe(true);
    });

    it('la misma clave por QR y luego por alumnoId (mismo alumno, misma clase) es el mismo intento: 200 repetida', async () => {
      const clave = randomUUID();
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }));

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C(), 'MANUAL', { claveIdempotencia: clave });

      expect(resultadoDe020(respuesta, 200).repetida).toBe(true);
      expect(await auditoria()).toHaveLength(1);
    });

    it('el permiso va antes que la clave: un entrenador que repite la clave recibe 403 SIN_PERMISO, no la asistencia', async () => {
      const clave = randomUUID();
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }));

      const respuesta = await autorizar(ctx, cookies.entrenador, alumno, C(), 'QR', { claveIdempotencia: clave });

      expect(resumen(respuesta)).toEqual([403, 'SIN_PERMISO']);
    });

    it('la clave es por academia: la misma clave en B no choca con la de A', async () => {
      const deB = await crearAlumno020(ctx, esc, { academia: 'B', claseIds: [esc.e.lunesB.id] });
      const clave = randomUUID();
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }));

      const respuesta = await autorizar(ctx, cookies.secretariaB, deB, esc.lunes19B.id, 'QR', {
        claveIdempotencia: clave,
      });

      expect(resultadoDe020(respuesta).repetida).toBe(false);
    });
  });

  describe('cualquier otro uso de la clave: 409 CLAVE_YA_USADA', () => {
    /** Autoriza con `clave` a un alumno y devuelve a ese alumno. */
    async function usadaPorUnaAutorizada(clave: string): Promise<AlumnoDeAsistencia> {
      const otro = await crearAlumno020(ctx, esc);
      resultadoDe020(await autorizar(ctx, cookies.secretaria, otro, C(), 'QR', { claveIdempotencia: clave }));
      return otro;
    }
    const sinDatosAjenos = (texto: string, ...datos: string[]) => {
      for (const dato of datos) expect(texto).not.toContain(dato);
    };

    it('otro alumno con la clave de una autorizada: 409 CLAVE_YA_USADA, sin detalles ni datos de la asistencia ajena, y no escribe', async () => {
      const clave = randomUUID();
      const otro = await usadaPorUnaAutorizada(clave);
      const antes = await fotoDeLasTablas(esc);

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(respuesta.body?.['detalles'] ?? null).toBeNull();
      sinDatosAjenos(respuesta.texto, otro.alumnoId, otro.dni, otro.token);
      expect(await fotoDeLasTablas(esc)).toEqual(antes);
    });

    it('el mismo alumno con otra clase (D) con la clave de su autorizada en C: 409 CLAVE_YA_USADA', async () => {
      const clave = randomUUID();
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }));

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, esc.lunes19b.id, 'QR', {
        claveIdempotencia: clave,
      });

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('la clave de una asistencia NORMAL (el marcado de su clase a las 18:05): 409 CLAVE_YA_USADA, no ASISTENCIA_YA_REGISTRADA', async () => {
      const clave = randomUUID();
      const dentro = en(ctx, esc, enLima(LUNES_14, '18:05'));
      const marcada = await marcar(ctx, 'QR', dentro.secretaria, alumno, { claveIdempotencia: clave });
      expect(marcada.status, marcada.texto.slice(0, 300)).toBe(201);
      const tarde = en(ctx, esc, AHORA_020);

      const respuesta = await autorizar(ctx, tarde.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
    });

    it('la clave de una asistencia RECUPERACION o posterior (sembradas en otro día): 409 CLAVE_YA_USADA', async () => {
      const recuperacion = randomUUID();
      const posterior = randomUUID();
      const filaBase = {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: alumno.claseId,
        usuarioId: esc.e.secretariaA.id,
      };
      const ayer = enLima('2026-12-07', '18:05');
      const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId });
      const habilitacion = await sembrarHabilitacion(esc, { alumnoId: alumno.alumnoId, matriculaOrigenId: origenId });
      await sembrarAgendada(esc, {
        habilitacionId: habilitacion.id,
        alumnoId: alumno.alumnoId,
        claseId: alumno.claseId,
        fecha: '2026-12-07',
      });
      await insertarAsistencia(
        'propietario',
        A(),
        filaAsistenciaValida(filaBase, {
          matricula_id: origenId,
          tipo: 'RECUPERACION',
          fecha: '2026-12-07',
          llegada_en: ayer,
          registrado_en: ayer,
          clave_idempotencia: recuperacion,
        }),
      );
      const antesAyer = enLima('2026-12-01', '18:05');
      await insertarAsistencia(
        'propietario',
        A(),
        filaAsistenciaValida(filaBase, {
          fecha: '2026-12-01',
          llegada_en: antesAyer,
          registrado_en: enLima('2026-12-01', '20:00'),
          metodo: 'MANUAL',
          registro_posterior: true,
          motivo: 'La secretaria no estaba en la entrada',
          clave_idempotencia: posterior,
        }),
      );

      const conRecuperacion = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', {
        claveIdempotencia: recuperacion,
      });
      const conPosterior = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', {
        claveIdempotencia: posterior,
      });

      expect(resumen(conRecuperacion), conRecuperacion.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(resumen(conPosterior), conPosterior.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
    });

    it('una autorizada sembrada con registro posterior no es el mismo intento aunque sea del mismo alumno y clase: 409 CLAVE_YA_USADA', async () => {
      const clave = randomUUID();
      const lunes7 = enLima('2026-12-07', '19:30');
      await insertarAsistencia(
        'propietario',
        A(),
        filaAsistenciaValida(
          {
            alumnoId: alumno.alumnoId,
            matriculaId: alumno.matriculaId,
            claseId: C(),
            usuarioId: esc.e.secretariaA.id,
          },
          {
            tipo: 'FUERA_HORARIO',
            fecha: '2026-12-07',
            llegada_en: lunes7,
            registrado_en: enLima('2026-12-07', '21:00'),
            metodo: 'MANUAL',
            registro_posterior: true,
            motivo: 'La secretaria no estaba en la entrada',
            clave_idempotencia: clave,
          },
        ),
      );

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
    });
  });

  describe('peticiones a la vez', () => {
    const cruzar = async (enviar: readonly (() => Promise<Awaited<ReturnType<typeof autorizar>>>)[]) => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerMatricula(A(), alumno.matriculaId),
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(todasEsperaron, 'las dos peticiones debían quedar esperando la matrícula').toBe(true);
      return resultados;
    };

    it('dos peticiones con la misma clave: la primera en llegar autoriza (201) y la segunda, que espera en la matrícula, vuelve a mirar la clave y responde 200 repetida; una sola fila, un solo descuento, una sola auditoría', async () => {
      const clave = randomUUID();
      const enviar = () => autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

      const [primera, segunda] = await cruzar([enviar, enviar]);

      expect(primera?.status, primera?.texto.slice(0, 300)).toBe(201);
      expect(segunda?.status, segunda?.texto.slice(0, 300)).toBe(200);
      expect(resultadoDe020(segunda as never, 200).repetida).toBe(true);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
      expect(await auditoria()).toHaveLength(1);
      sinInterbloqueo([primera as never, segunda as never]);
    });

    it('dos claves distintas para el mismo alumno: la primera en llegar autoriza (201) y la otra responde 409 ASISTENCIA_YA_REGISTRADA; una sola fila y un solo descuento', async () => {
      const [primera, segunda] = await cruzar([
        () => autorizar(ctx, cookies.secretaria, alumno, C()),
        () => autorizar(ctx, cookies.secretaria, alumno, C(), 'MANUAL'),
      ]);

      expect(primera?.status, primera?.texto.slice(0, 300)).toBe(201);
      expect(resumen(segunda as never), segunda?.texto.slice(0, 300)).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
      sinInterbloqueo([primera as never, segunda as never]);
    });

    it('sin retener nada, cinco peticiones con la misma clave: una autoriza y las demás responden 200 repetida, sin 5xx y con una sola fila', async () => {
      const clave = randomUUID();

      const respuestas = await Promise.all(
        Array.from({ length: 5 }, () =>
          autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }),
        ),
      );

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
      expect(respuestas.filter((r) => r.status === 200)).toHaveLength(4);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
      sinInterbloqueo(respuestas);
    });

    it('sin retener nada, cinco claves distintas para el mismo alumno: una autoriza y las demás responden 409 ASISTENCIA_YA_REGISTRADA, sin 5xx y con una sola fila', async () => {
      const respuestas = await Promise.all(
        Array.from({ length: 5 }, (_valor, i) =>
          autorizar(ctx, cookies.secretaria, alumno, C(), i % 2 === 0 ? 'QR' : 'MANUAL'),
        ),
      );

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
      expect(
        respuestas.filter((r) => r.status !== 201).map((r) => resumen(r)),
        'el resto responde ASISTENCIA_YA_REGISTRADA',
      ).toEqual(Array.from({ length: 4 }, () => [409, 'ASISTENCIA_YA_REGISTRADA']));
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
      sinInterbloqueo(respuestas);
    });
  });

  describe('la clave de una autorizada no sirve para marcar (criterio 24)', () => {
    async function autorizadaConClave(): Promise<string> {
      const clave = randomUUID();
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }));
      return clave;
    }

    it('POST /api/asistencias/qr con esa clave y el QR del mismo alumno responde 409 CLAVE_YA_USADA (con una clave nueva, ASISTENCIA_YA_REGISTRADA)', async () => {
      const clave = await autorizadaConClave();
      const antes = await fotoDeLasTablas(esc);

      const conLaClave = await marcar(ctx, 'QR', cookies.secretaria, alumno, { claveIdempotencia: clave });
      const conOtra = await marcar(ctx, 'QR', cookies.secretaria, alumno);

      expect(resumen(conLaClave), conLaClave.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(resumen(conOtra), conOtra.texto.slice(0, 300)).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
      expect(await fotoDeLasTablas(esc)).toEqual(antes);
    });

    it('POST /api/asistencias/manual con esa clave y el alumnoId del mismo alumno responde 409 CLAVE_YA_USADA', async () => {
      const clave = await autorizadaConClave();

      const respuesta = await marcar(ctx, 'MANUAL', cookies.secretaria, alumno, { claveIdempotencia: clave });

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
    });

    it('POST /api/asistencias/posterior con esa clave responde 409 CLAVE_YA_USADA (con una clave nueva, 201: su clase es de otra hora, 045a)', async () => {
      const clave = await autorizadaConClave();
      const posterior = (claveIdempotencia: string) =>
        ctx.http.post(
          RUTA_ASISTENCIA_POSTERIOR,
          cuerpoPosterior(alumno.alumnoId, LUNES_14, '18:20', { claveIdempotencia }),
          {
            cookie: cookies.secretaria,
          },
        );

      const conLaClave = await posterior(clave);
      const conOtra = await posterior(randomUUID());

      expect(resumen(conLaClave), conLaClave.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(conOtra.status, conOtra.texto.slice(0, 300)).toBe(201);
    });

    it('la clave de una autorizada de otro alumno tampoco sirve para marcar a un tercero (ni por QR ni manual ni posterior)', async () => {
      const clave = await autorizadaConClave();
      const tercero = await crearAlumno020(ctx, esc);
      const dentro = en(ctx, esc, enLima(LUNES_14, '18:05'));

      const porQr = await marcar(ctx, 'QR', dentro.secretaria, tercero, { claveIdempotencia: clave });
      const manual = await marcar(ctx, 'MANUAL', dentro.secretaria, tercero, { claveIdempotencia: clave });

      expect(codigoDe(porQr)).toBe('CLAVE_YA_USADA');
      expect(codigoDe(manual)).toBe('CLAVE_YA_USADA');
    });

    it('con la falta de su clase de hoy, la clave de la autorizada tampoco registra el posterior ni cubre otra vez la falta', async () => {
      const falta = filaInasistenciaValida(
        { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
        { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
      );
      await insertarInasistencia('propietario', A(), falta);
      const clave = await autorizadaConClave();

      const respuesta = await ctx.http.post(
        RUTA_ASISTENCIA_POSTERIOR,
        cuerpoPosterior(alumno.alumnoId, LUNES_14, '18:20', { claveIdempotencia: clave }),
        { cookie: cookies.secretaria },
      );

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      const [fila] = (await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === LUNES_14);
      expect(fila?.asistencia_id, 'la falta sigue cubierta por la autorizada').not.toBeNull();
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
    });
  });
});
