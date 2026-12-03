// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  type PersonaSembrada,
  sembrarClase,
  sembrarPersona,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_ASISTENCIA_PARTICULAR,
  cuerpoAsistenciaParticular,
  DIA_DE_LA_SESION,
  type Escenario016b,
  HORA_DE_LA_SESION,
  leerAsistenciaDeClase,
  MOTIVO_POSTERIOR,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
} from '../../utilidades/escenario-sesion-particular';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterio 34 (crítico, RN-22, D-16): cada registro escribe `ASISTENCIA_PARTICULAR_REGISTRADA` (entidad `clase_particular`, `datosDespues: { asistenciaId, fecha, horaLlegada, estadoLlegada, registroPosterior }` y el `motivo` si es posterior), con la IP, sin DNI. Un reintento (200) o un rechazo no audita.
// Lecturas estrictas elegidas: (1) `datosDespues` tiene exactamente esas cinco claves (ni el motivo ni nada más: el `motivo` va en la columna `motivo` de la auditoría, y es nulo si el registro es normal); (2) `asistenciaId` es el id de la fila de `asistencias`, `fecha` es `YYYY-MM-DD`, `horaLlegada` es `HH:MM` (con o sin segundos) en Lima y `estadoLlegada` y
// `registroPosterior` son los de la respuesta; (3) la entidad_id es la de la clase y el actor es quien registró (tipo `USUARIO`); (4) sin DNI ni nombres ni teléfono en ninguna columna de la fila; (5) «un rechazo» es cualquier 4xx del registro (cuerpo inválido, 404, 409 por el estado, `CLASE_NO_INICIADA`, `MOTIVO_OBLIGATORIO`, `CLAVE_YA_USADA`, `ASISTENCIA_YA_REGISTRADA`): no deja ninguna fila de esta acción.

const HORA = (valor: string) => new RegExp(`^${valor}(:00)?$`);

function datos(fila: FilaAuditoria | undefined): Objeto {
  const valor = fila?.datos_despues;
  expect(valor, 'datos_despues es un objeto').toBeTruthy();
  return valor as Objeto;
}

describe('la auditoría de la sesión de la clase particular (criterio 34)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;
  let persona: PersonaSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
    persona = await sembrarPersona(esc.e.A.id, { nombres: 'Valeria', apellidos: 'Mendoza Salas' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const filas = () => leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR);
  const pagada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, {
      estado: 'PAGADA',
      fecha: DIA_DE_LA_SESION,
      horaInicio: HORA_DE_LA_SESION,
      alumnoId: persona.id,
      ...sobre,
    });
  const sinDatosPersonales = (fila: FilaAuditoria | undefined) => {
    const texto = JSON.stringify(fila);
    expect(texto, 'sin el DNI').not.toContain(persona.dni);
    expect(texto, 'sin los nombres').not.toContain('Mendoza');
    expect(texto, 'sin los nombres').not.toContain('Valeria');
  };

  it('un registro dentro de la clase audita una fila: entidad clase_particular, el actor, la IP y las cinco claves de datosDespues; sin motivo y sin DNI', async () => {
    const clase = await pagada();
    const sesiones = sesionesEn(ctx, esc, enLima(DIA_DE_LA_SESION, '19:05:00.000'));

    const respuesta = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id);

    expect(respuesta.status, respuesta.texto).toBe(201);
    const registradas = await filas();
    expect(registradas).toHaveLength(1);
    const [fila] = registradas;
    const [asistencia] = await leerAsistenciaDeClase(A(), clase.id);
    expect(fila).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: clase.id,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.secretariaA.id,
      motivo: null,
    });
    expect(fila?.ip).toMatch(IP_RE);
    const despues = datos(fila);
    expect(Object.keys(despues).sort()).toEqual([
      'asistenciaId',
      'estadoLlegada',
      'fecha',
      'horaLlegada',
      'registroPosterior',
    ]);
    expect(despues).toMatchObject({
      asistenciaId: asistencia?.id,
      fecha: DIA_DE_LA_SESION,
      estadoLlegada: 'PUNTUAL',
      registroPosterior: false,
    });
    expect(String(despues['horaLlegada'])).toMatch(HORA('19:05'));
    sinDatosPersonales(fila);
  });

  it('una llegada tarde audita estadoLlegada TARDE y la hora de llegada de Lima', async () => {
    const clase = await pagada();
    const sesiones = sesionesEn(ctx, esc, enLima(DIA_DE_LA_SESION, '19:30:00.000'));

    const respuesta = await registrarAsistenciaApi(ctx, sesiones.admin, clase.id);

    expect(respuesta.status, respuesta.texto).toBe(201);
    const [fila] = await filas();
    expect(fila).toMatchObject({ actor_id: esc.e.adminA.id, motivo: null });
    expect(datos(fila)).toMatchObject({ estadoLlegada: 'TARDE', registroPosterior: false });
    expect(String(datos(fila)['horaLlegada'])).toMatch(HORA('19:30'));
  });

  it('un registro posterior audita su motivo en la columna motivo, registroPosterior verdadero y la hora de llegada dicha por quien registra', async () => {
    const clase = await pagada();
    const sesiones = sesionesEn(ctx, esc, enLima('2026-12-03', '09:00:00.000'));

    const respuesta = await registrarAsistenciaApi(
      ctx,
      sesiones.secretaria,
      clase.id,
      cuerpoAsistenciaParticular({ horaLlegada: '19:30', motivo: MOTIVO_POSTERIOR }),
    );

    expect(respuesta.status, respuesta.texto).toBe(201);
    const registradas = await filas();
    expect(registradas).toHaveLength(1);
    const [fila] = registradas;
    const [asistencia] = await leerAsistenciaDeClase(A(), clase.id);
    expect(fila).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: clase.id,
      actor_id: esc.e.secretariaA.id,
      motivo: MOTIVO_POSTERIOR,
    });
    expect(fila?.ip).toMatch(IP_RE);
    expect(Object.keys(datos(fila)).sort()).toEqual([
      'asistenciaId',
      'estadoLlegada',
      'fecha',
      'horaLlegada',
      'registroPosterior',
    ]);
    expect(datos(fila)).toMatchObject({
      asistenciaId: asistencia?.id,
      fecha: DIA_DE_LA_SESION,
      estadoLlegada: 'TARDE',
      registroPosterior: true,
    });
    expect(String(datos(fila)['horaLlegada'])).toMatch(HORA('19:30'));
    sinDatosPersonales(fila);
  });

  it('un reintento con la misma clave (200) no audita otra vez', async () => {
    const clase = await pagada();
    const sesiones = sesionesEn(ctx, esc, enLima(DIA_DE_LA_SESION, '19:05:00.000'));
    const cuerpo = cuerpoAsistenciaParticular();

    const primera = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, cuerpo);
    const segunda = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, cuerpo);

    expect([primera.status, segunda.status], segunda.texto).toEqual([201, 200]);
    expect(await filas()).toHaveLength(1);
  });

  describe('un rechazo no audita', () => {
    const rechazos: Array<{
      nombre: string;
      hora: string;
      estado?: 'AUTORIZADA' | 'CREADA' | 'CANCELADA';
      cuerpo?: Objeto;
      esperado: number;
    }> = [
      { nombre: 'antes de la clase (CLASE_NO_INICIADA)', hora: '18:59:59.999', esperado: 409 },
      { nombre: 'registro posterior sin motivo (MOTIVO_OBLIGATORIO)', hora: '21:00:00.000', esperado: 409 },
      {
        nombre: 'registro posterior con una hora fuera de la clase (HORA_FUERA_DE_LA_CLASE)',
        hora: '21:00:00.000',
        cuerpo: { horaLlegada: '20:30', motivo: MOTIVO_POSTERIOR },
        esperado: 409,
      },
      {
        nombre: 'dentro de la clase con un motivo de más (400)',
        hora: '19:05:00.000',
        cuerpo: { motivo: MOTIVO_POSTERIOR },
        esperado: 400,
      },
      {
        nombre: 'una clase autorizada, sin pagar (CLASE_PARTICULAR_NO_PAGADA)',
        hora: '19:05:00.000',
        estado: 'AUTORIZADA',
        esperado: 409,
      },
      {
        nombre: 'una clase creada (CLASE_PARTICULAR_NO_REGISTRABLE)',
        hora: '19:05:00.000',
        estado: 'CREADA',
        esperado: 409,
      },
      {
        nombre: 'una clase cancelada (CLASE_PARTICULAR_NO_REGISTRABLE)',
        hora: '19:05:00.000',
        estado: 'CANCELADA',
        esperado: 409,
      },
    ];

    it.each(rechazos)('$nombre', async ({ hora, estado, cuerpo, esperado }) => {
      const clase = await pagada(estado ? { estado } : {});
      const sesiones = sesionesEn(ctx, esc, enLima(DIA_DE_LA_SESION, hora));

      const respuesta = await registrarAsistenciaApi(
        ctx,
        sesiones.secretaria,
        clase.id,
        cuerpoAsistenciaParticular(cuerpo ?? {}),
      );

      expect(respuesta.status, respuesta.texto).toBe(esperado);
      expect(await filas()).toEqual([]);
    });

    it('la clase ya registrada con otra clave (ASISTENCIA_YA_REGISTRADA) y una clave ajena (CLAVE_YA_USADA) no suman filas', async () => {
      const clase = await pagada();
      const otra = await pagada({ horaInicio: '17:00' });
      const sesiones = sesionesEn(ctx, esc, enLima(DIA_DE_LA_SESION, '19:05:00.000'));
      const clave = randomUUID();

      const primera = await registrarAsistenciaApi(
        ctx,
        sesiones.secretaria,
        clase.id,
        cuerpoAsistenciaParticular({ claveIdempotencia: clave }),
      );
      const repetida = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id);
      const ajena = await registrarAsistenciaApi(
        ctx,
        sesiones.secretaria,
        otra.id,
        cuerpoAsistenciaParticular({ claveIdempotencia: clave }),
      );

      expect([primera.status, repetida.status, ajena.status]).toEqual([201, 409, 409]);
      expect(await filas()).toHaveLength(1);
    });

    it('un id que no existe (404) y un cuerpo inválido (400) no auditan', async () => {
      const clase = await pagada();
      const sesiones = sesionesEn(ctx, esc, enLima(DIA_DE_LA_SESION, '19:05:00.000'));

      const inexistente = await registrarAsistenciaApi(ctx, sesiones.secretaria, randomUUID());
      const invalido = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, {
        claveIdempotencia: 'no-es-uuid',
      });

      expect([inexistente.status, invalido.status]).toEqual([404, 400]);
      expect(await filas()).toEqual([]);
    });
  });
});
