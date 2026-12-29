// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { fijarConfiguracion } from '../../utilidades/configuracion';
import { type AppCarnet, crearAppCarnet, fijarQr } from '../../utilidades/escenario-carnet';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import {
  alas,
  asistencias,
  CLAVES_DE_LA_ASISTENCIA,
  CLAVES_DE_LA_CLASE,
  CLAVES_DEL_ENTRENADOR,
  CLAVES_DEL_RECHAZO,
  CLAVES_DEL_RESULTADO,
  codigo,
  crearClase,
  enLima,
  type Escenario035,
  faltas,
  filaDeAsistencia,
  insertar,
  instantanea,
  leer,
  LUNES,
  MARTES,
  PREFIJO,
  prepararEscenario,
  qrDe,
  rechazo,
  resultado,
  sembrarCierre,
  sembrarParticular,
  tokenAleatorio,
  validas,
  vuelta,
  ZONAS,
} from './utilidades';

// Criterio 6 (crítico, RN-06, D-23): dos rutas y un escáner; todo lo que no es un QR de entrenador de la academia, el mismo 404 sin decir de quién es ni escribir.
// Criterio 7 (crítico, D-42 punto 4, D-11, RNF-12): desde 30 minutos antes del bloque y hasta el fin de cada clase, puntual o tarde por minuto, con el proceso en UTC y en Asia/Tokyo.
// Criterio 10 (crítico, RN-33): el orden de las comprobaciones y los rechazos.
// Nombres fijados por estas pruebas: `detalles.asistencia` lleva al menos `horaLlegada`; `detalles.entrenador` y `detalles.reemplazadoPor`, `nombres` y `apellidos`; `detalles.clase`, `horaInicio`.

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(ZONAS)('el escáner de los entrenadores con el proceso en TZ=%s', (zona) => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(() => {
    process.env['TZ'] = zona;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  describe('criterio 7: lunes 08/03, E1 sin marcas', () => {
    let esc: Escenario035;
    beforeEach(async () => {
      esc = await prepararEscenario(ctx);
    });

    const leerALas = (hora: string) => leer(ctx, alas(ctx, esc, hora).secretaria, esc.qr.e1);

    it('16:29:59.999 responde SIN_CLASE_AHORA con la próxima clase y desde cuándo, sin escribir', async () => {
      const antes = await instantanea(esc);

      const respuesta = await leerALas('16:29:59.999');

      const detalles = rechazo(respuesta, 'SIN_CLASE_AHORA', 'AMARILLA');
      expect(respuesta.body?.['mensaje']).toBe('Su clase es a las 17:00. Puede marcar desde las 16:30');
      expect(Object.keys(detalles).sort()).toEqual(CLAVES_DEL_RECHAZO);
      expect(detalles.proxima).toEqual({ horaInicio: '17:00', horaFin: '18:00', desde: '16:30' });
      expect(detalles.entrenador).toMatchObject({ nombres: 'Mario', apellidos: 'Quispe' });
      expect(await instantanea(esc)).toBe(antes);
    });

    it.each([
      ['16:30:00.000', '17:00', 'PUNTUAL'],
      ['17:10:59.999', '17:00', 'PUNTUAL'],
      ['17:11:00.000', '17:00', 'TARDE'],
      ['17:59:59.999', '17:00', 'TARDE'],
      ['18:00:00.000', '18:00', 'PUNTUAL'],
    ])('%s responde 201 en la clase de las %s, %s', async (hora, clase, estado) => {
      const respuesta = await leerALas(hora);

      const marcada = resultado(respuesta);
      expect(Object.keys(marcada).sort()).toEqual(CLAVES_DEL_RESULTADO);
      expect(Object.keys(marcada.entrenador).sort()).toEqual(CLAVES_DEL_ENTRENADOR);
      expect(Object.keys(marcada.asistencia).sort()).toEqual(CLAVES_DE_LA_ASISTENCIA);
      expect(Object.keys(marcada.clase).sort()).toEqual(CLAVES_DE_LA_CLASE);
      expect(marcada.entrenador).toEqual({ id: esc.e1.id, nombres: 'Mario', apellidos: 'Quispe' });
      expect(marcada.asistencia).toMatchObject({
        fecha: LUNES,
        horaLlegada: hora.slice(0, 5),
        tipo: 'TITULAR',
        estadoLlegada: estado,
        metodo: 'QR',
      });
      expect(marcada.clase).toMatchObject({ id: esc.clases[clase]?.id, nivel: 'BASICO', horaInicio: clase });
      expect(marcada.continuaHasta).toBe('20:00');
      expect(marcada.repetida).toBe(false);
      expect(respuesta.cacheControl).toContain('no-store');

      const [fila, ...resto] = await asistencias(esc.A.id);
      expect(resto).toEqual([]);
      expect(fila).toMatchObject({
        id: marcada.asistencia.id,
        entrenador_id: esc.e1.id,
        clase_id: esc.clases[clase]?.id,
        fecha: LUNES,
        hora_inicio: clase,
        tipo: 'TITULAR',
        estado_llegada: estado,
        metodo: 'QR',
        motivo: null,
        registrado_por: esc.secretaria.id,
        continua_de: null,
        anulada_en: null,
      });
      expect(fila?.llegada_en.toISOString()).toBe(enLima(LUNES, hora).toISOString());
      expect(fila?.clave_idempotencia).not.toBeNull();
    });

    it('a las 18:00 sin haber marcado, se marca c2 y c1 queda como falta', async () => {
      resultado(await leerALas('18:00:00.000'));

      await vuelta(ctx, enLima(LUNES, '18:00:00.000'));

      expect((await faltas(esc.A.id)).map((f) => [f.entrenador_id, f.clase_id])).toEqual([[esc.e1.id, esc.c1.id]]);
      expect((await validas(esc.A.id)).map((f) => f.clase_id)).toEqual([esc.c2.id]);
    });

    it('20:00:00.000 responde SIN_CLASE_AHORA sin próxima clase', async () => {
      const detalles = rechazo(await leerALas('20:00:00.000'), 'SIN_CLASE_AHORA', 'AMARILLA');

      expect(detalles.proxima).toBeNull();
      expect(await asistencias(esc.A.id)).toEqual([]);
    });

    it.each([
      [0, '17:00:59.999', 'PUNTUAL'],
      [0, '17:01:00.000', 'TARDE'],
      [30, '17:30:59.999', 'PUNTUAL'],
      [30, '17:31:00.000', 'TARDE'],
    ])('con la tolerancia en %i, %s es %s', async (tolerancia, hora, estado) => {
      await fijarConfiguracion(esc.A.id, { toleranciaTardanzaMinutos: tolerancia });

      expect(resultado(await leerALas(hora)).asistencia.estadoLlegada).toBe(estado);
    });

    it('cambiar la tolerancia no cambia lo guardado', async () => {
      resultado(await leerALas('17:05'));

      await fijarConfiguracion(esc.A.id, { toleranciaTardanzaMinutos: 0 });

      expect((await asistencias(esc.A.id)).map((f) => f.estado_llegada)).toEqual(['PUNTUAL']);
    });

    it('la clase de 20:00 a 21:00 se marca desde las 19:30 y guarda la fecha de Lima (en UTC ya es el día siguiente)', async () => {
      const noche = await crearClase(esc.A.id, esc.e2.id, '20:00');
      const antes = rechazo(await leer(ctx, alas(ctx, esc, '19:29:59.999').secretaria, esc.qr.e2), 'SIN_CLASE_AHORA');
      expect(antes.proxima).toEqual({ horaInicio: '20:00', horaFin: '21:00', desde: '19:30' });

      const marcada = resultado(await leer(ctx, alas(ctx, esc, '20:05').secretaria, esc.qr.e2));

      expect(marcada.asistencia).toMatchObject({ fecha: LUNES, horaLlegada: '20:05' });
      expect(marcada.clase.id).toBe(noche.id);
      expect((await asistencias(esc.A.id)).map((f) => f.fecha)).toEqual([LUNES]);
    });
  });

  describe('criterio 10: el orden y los rechazos', () => {
    let esc: Escenario035;
    beforeEach(async () => {
      esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    });

    const inactivar = (usuarioId: string) =>
      ejecutarComo('propietario', `UPDATE usuarios SET estado = 'INACTIVO' WHERE id = $1::uuid`, [usuarioId], {
        academiaId: esc.A.id,
      });

    async function sinEscribir(trabajo: () => Promise<RespuestaApi>): Promise<RespuestaApi> {
      const antes = await instantanea(esc);
      const respuesta = await trabajo();
      expect(await instantanea(esc), 'un rechazo no escribe ni audita').toBe(antes);
      return respuesta;
    }

    it('el 401 del actor gana al 404 del QR: sin sesión, o con la secretaria desactivada', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      expect((await leer(ctx, undefined, 'basura')).status).toBe(401);
      await inactivar(esc.secretaria.id);

      expect((await sinEscribir(() => leer(ctx, cookie, 'basura'))).status).toBe(401);
      expect((await sinEscribir(() => leer(ctx, cookie, esc.qr.e1))).status).toBe(401);
    });

    it('el 404 del QR gana a la clave: con una clave ya usada y un QR desconocido, 404', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const clave = randomUUID();
      resultado(await leer(ctx, cookie, esc.qr.e1, { claveIdempotencia: clave }));

      const respuesta = await leer(ctx, cookie, `${PREFIJO}${tokenAleatorio()}`, { claveIdempotencia: clave });

      expect([respuesta.status, codigo(respuesta)]).toEqual([404, 'QR_NO_RECONOCIDO']);
    });

    it('la clave gana a ENTRENADOR_INACTIVO: repetir una lectura de quien ya está inactivo responde 200', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const clave = randomUUID();
      const primera = resultado(await leer(ctx, cookie, esc.qr.e1, { claveIdempotencia: clave }));
      await inactivar(esc.e1.id);

      const repetida = resultado(await leer(ctx, cookie, esc.qr.e1, { claveIdempotencia: clave }), 200);

      expect(repetida.asistencia).toEqual(primera.asistencia);
      expect(repetida.repetida).toBe(true);
    });

    it('un entrenador inactivo, con clase ahora o sin ninguna: ENTRENADOR_INACTIVO en rojo', async () => {
      await inactivar(esc.e1.id);
      await inactivar(esc.e2.id);
      const cookie = alas(ctx, esc, '17:05').secretaria;

      rechazo(await sinEscribir(() => leer(ctx, cookie, esc.qr.e1)), 'ENTRENADOR_INACTIVO', 'ROJA');
      rechazo(await sinEscribir(() => leer(ctx, cookie, esc.qr.e2)), 'ENTRENADOR_INACTIVO', 'ROJA');
    });

    it('ya marcó: ASISTENCIA_YA_REGISTRADA en amarillo, con esa marca', async () => {
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      const cookie = alas(ctx, esc, '17:30').secretaria;

      const detalles = rechazo(
        await sinEscribir(() => leer(ctx, cookie, esc.qr.e1)),
        'ASISTENCIA_YA_REGISTRADA',
        'AMARILLA',
      );

      expect(Object.keys(detalles).sort()).toEqual(CLAVES_DEL_RECHAZO);
      expect(detalles.asistencia).toMatchObject({ horaLlegada: '17:05' });
      expect(detalles.clase).toMatchObject({ horaInicio: '17:00' });
      expect(detalles.reemplazadoPor).toBeNull();
      expect(detalles.proxima).toBeNull();
    });

    it('su única clase la cubre otro: CLASE_REEMPLAZADA, con quién', async () => {
      await insertar(
        'propietario',
        'asistencias_entrenador',
        esc.A.id,
        filaDeAsistencia(esc, esc.c1, {
          entrenador_id: esc.e2.id,
          tipo: 'REEMPLAZO',
          estado_llegada: null,
          metodo: 'MANUAL',
          motivo: 'Cubre a Mario',
        }),
      );
      const cookie = alas(ctx, esc, '17:30').secretaria;

      const detalles = rechazo(await sinEscribir(() => leer(ctx, cookie, esc.qr.e1)), 'CLASE_REEMPLAZADA', 'AMARILLA');

      expect(detalles.reemplazadoPor).toMatchObject({ nombres: 'Lucia', apellidos: 'Flores' });
    });

    it('la piscina está cerrada a esa hora: CLASE_CERRADA en amarillo', async () => {
      await sembrarCierre(esc, LUNES);
      const cookie = alas(ctx, esc, '17:05').secretaria;

      rechazo(await sinEscribir(() => leer(ctx, cookie, esc.qr.e1)), 'CLASE_CERRADA', 'AMARILLA');
    });

    it('sin clases, o en un día sin clase: SIN_CLASE_AHORA sin próxima', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      expect(
        rechazo(await sinEscribir(() => leer(ctx, cookie, esc.qr.e2)), 'SIN_CLASE_AHORA', 'AMARILLA').proxima,
      ).toBeNull();

      const martes = alas(ctx, esc, '17:05', MARTES).secretaria;
      expect(rechazo(await leer(ctx, martes, esc.qr.e1), 'SIN_CLASE_AHORA').proxima).toBeNull();
    });

    it.each([
      ['inactiva', 'activo = false'],
      ['que ya no está vigente ese mes', `vigencia_fin = DATE '2027-02-28'`],
      ['creada después de empezar', `creado_en = TIMESTAMPTZ '2027-03-08 17:01:00-05'`],
    ])('una clase %s no es una sesión', async (_nombre, cambio) => {
      await ejecutarComo('propietario', `UPDATE clases SET ${cambio} WHERE id = $1::uuid`, [esc.c1.id], {
        academiaId: esc.A.id,
      });

      rechazo(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1), 'SIN_CLASE_AHORA');
      expect(await asistencias(esc.A.id)).toEqual([]);
    });

    it('una clase particular no es una sesión: no se marca', async () => {
      await sembrarParticular(esc, esc.e2.id, '17:00');

      rechazo(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e2), 'SIN_CLASE_AHORA');
      expect(await asistencias(esc.A.id)).toEqual([]);
    });
  });

  describe('criterio 6: un solo escáner, dos rutas', () => {
    let esc: Escenario035;
    let contenidoDeAlumno: string;

    beforeEach(async () => {
      esc = await prepararEscenario(ctx);
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT id FROM alumnos WHERE academia_id = $1::uuid ORDER BY id LIMIT 1`,
        [esc.A.id],
        { academiaId: esc.A.id },
      );
      const token = tokenAleatorio();
      await fijarQr(esc.A.id, (rows[0] as { id: string }).id, { token });
      contenidoDeAlumno = `AQ1:${token}`;
    });

    const enLaDeAlumnos = (cookie: string, contenido: string) =>
      ctx.http.post('/api/asistencias/qr', { contenido, claveIdempotencia: randomUUID() }, { cookie });

    it('el QR de un entrenador en la ruta de alumnos: 404 QR_NO_RECONOCIDO, sin decir de quién es ni escribir', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const antes = await instantanea(esc);

      const respuesta = await enLaDeAlumnos(cookie, esc.qr.e1);
      const inventado = await enLaDeAlumnos(cookie, 'basura');

      expect([respuesta.status, codigo(respuesta)]).toEqual([404, 'QR_NO_RECONOCIDO']);
      expect(respuesta.body).toEqual(inventado.body);
      expect(respuesta.texto).not.toMatch(/Mario|Quispe/);
      expect(await instantanea(esc)).toBe(antes);
    });

    it('en la ruta de entrenadores, todo lo que no es el QR vigente de un entrenador de la academia: el mismo 404, sin escribir', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const token = esc.qr.e1.slice(PREFIJO.length);
      const regenerado = esc.qr.e2;
      await ejecutarComo(
        'propietario',
        'UPDATE qr_entrenadores SET token = $1 WHERE entrenador_id = $2::uuid',
        [tokenAleatorio(), esc.e2.id],
        { academiaId: esc.A.id },
      );
      const contenidos = [
        contenidoDeAlumno,
        `AQ1:${token}`,
        esc.e1.dni,
        `${PREFIJO}${esc.e1.dni}`,
        esc.e1.id,
        `${PREFIJO}${esc.e1.id}`,
        token,
        ` ${esc.qr.e1}`,
        `${esc.qr.e1} `,
        `${PREFIJO} ${token}`,
        `${PREFIJO}${token.slice(1)}`,
        `${PREFIJO}${token}a`,
        regenerado,
        esc.qr.e1B,
      ];
      expect((await qrDe(esc.B.id, esc.e1B.id))?.token).toBe(esc.qr.e1B.slice(PREFIJO.length));
      const antes = await instantanea(esc);

      const respuestas = [];
      for (const contenido of contenidos) respuestas.push(await leer(ctx, cookie, contenido));

      for (const [i, respuesta] of respuestas.entries()) {
        expect([respuesta.status, codigo(respuesta)], contenidos[i]).toEqual([404, 'QR_NO_RECONOCIDO']);
        expect(respuesta.body, contenidos[i]).toEqual(respuestas[0]?.body);
      }
      expect(await instantanea(esc)).toBe(antes);
    });
  });
});
