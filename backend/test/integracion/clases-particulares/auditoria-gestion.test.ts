// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_ACTUALIZADA,
  ACCION_CLASE_AUTORIZADA,
  ACCION_CLASE_CANCELADA,
  ACCION_CLASE_CREADA,
  ACCION_CLASE_REPROGRAMADA,
  ACCIONES_DE_GESTION,
  autorizarClaseApi,
  cancelarClaseApi,
  claseDe,
  crearClaseApi,
  cuerpoAlta,
  cuerpoCancelacion,
  cuerpoReprogramacion,
  editarClaseApi,
  type Escenario016,
  FECHA_CLASE,
  instantaneaCompleta,
  type PersonaSembrada,
  prepararEscenarioDe016,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterio 15 (crítico, RN-22, RNF-06): en la misma transacción, con la IP y sin DNI: `CLASE_PARTICULAR_CREADA` (entidad `clase_particular`, `datosDespues` con todos los campos), `CLASE_PARTICULAR_ACTUALIZADA` (`datosAntes` y `datosDespues` de lo que cambió), `CLASE_PARTICULAR_AUTORIZADA`, `CLASE_PARTICULAR_REPROGRAMADA` (con su `motivo`, antes y después) y
// `CLASE_PARTICULAR_CANCELADA` (con su `motivo`). Un alta con `autorizar: true` escribe la creada y la autorizada. Un rechazo o un 200 sin cambios no audita.
// Lecturas estrictas elegidas: (1) los nombres de los campos de `datosAntes` y `datosDespues` son los del contrato público en camelCase (`alumnoId`, `entrenadorId`, `fecha`, `horaInicio`, `duracionMinutos`, `precio`, `estado`), el precio como texto con dos decimales o como el texto de soles enteros (`"50.00"` o `"50"`) y la hora como `HH:MM` (con o sin
// segundos); (2) «todos los campos» de la creada son esos siete; (3) «de lo que cambió» es que `datosAntes` y `datosDespues` traen los campos que cambiaron con su valor viejo y su valor nuevo (pueden traer además otros); (4) la reprogramación trae el valor viejo y el nuevo de la fecha, la hora, la duración y el entrenador que cambian, y el `motivo` va en la columna `motivo` de la auditoría;
// (5) la entidad es `clase_particular` y la entidad_id es la de la clase; (6) la auditoría no lleva el DNI ni los nombres de la persona.

const PRECIO = (valor: string) => new RegExp(`^${valor}(\\.00)?$`);
const HORA = (valor: string) => new RegExp(`^${valor}(:00)?$`);

function datos(fila: FilaAuditoria | undefined, cual: 'datos_antes' | 'datos_despues'): Objeto {
  const valor = fila?.[cual];
  expect(valor, `${cual} es un objeto`).toBeTruthy();
  return valor as Objeto;
}

describe('la auditoría de la gestión de las clases particulares (criterio 15)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;
  let persona: PersonaSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
    persona = await sembrarPersona(esc.e.A.id, { nombres: 'Valeria', apellidos: 'Mendoza Salas' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const filas = (accion: string) => leerAuditoriaDeAcademia(A(), accion);
  const todas = async () => (await Promise.all(ACCIONES_DE_GESTION.map(filas))).flat();
  const sinDatosPersonales = (fila: FilaAuditoria | undefined) => {
    const texto = JSON.stringify(fila);
    expect(texto, 'sin el DNI').not.toContain(persona.dni);
    expect(texto, 'sin los nombres').not.toContain('Mendoza');
  };

  it('el alta audita CLASE_PARTICULAR_CREADA: entidad clase_particular, el actor, la IP y datosDespues con todos los campos', async () => {
    const respuesta = await crearClaseApi(ctx, esc.cookies.admin2, cuerpoAlta(persona.id, esc.e.entrenadorA.id));

    const creadas = await filas(ACCION_CLASE_CREADA);
    expect(creadas).toHaveLength(1);
    const [fila] = creadas;
    expect(fila).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: claseDe(respuesta).id,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA2.id,
    });
    expect(fila?.ip).toMatch(IP_RE);
    const despues = datos(fila, 'datos_despues');
    expect(despues).toMatchObject({
      alumnoId: persona.id,
      entrenadorId: esc.e.entrenadorA.id,
      fecha: '2026-12-15',
      duracionMinutos: 60,
      estado: 'CREADA',
    });
    expect(String(despues['precio'])).toMatch(PRECIO('50'));
    expect(String(despues['horaInicio'])).toMatch(HORA('10:00'));
    sinDatosPersonales(fila);
    expect(await filas(ACCION_CLASE_AUTORIZADA)).toEqual([]);
  });

  it('un alta con autorizar: true escribe CLASE_PARTICULAR_CREADA y CLASE_PARTICULAR_AUTORIZADA, la autorizada después de la creada, con el mismo actor y la IP', async () => {
    const respuesta = await crearClaseApi(
      ctx,
      esc.cookies.admin,
      cuerpoAlta(persona.id, esc.e.entrenadorA.id, { autorizar: true }),
    );

    const creadas = await filas(ACCION_CLASE_CREADA);
    const autorizadas = await filas(ACCION_CLASE_AUTORIZADA);
    expect(creadas).toHaveLength(1);
    expect(autorizadas).toHaveLength(1);
    for (const fila of [creadas[0], autorizadas[0]]) {
      expect(fila).toMatchObject({
        entidad: 'clase_particular',
        entidad_id: claseDe(respuesta).id,
        actor_id: esc.e.adminA.id,
      });
      expect(fila?.ip).toMatch(IP_RE);
      sinDatosPersonales(fila);
    }
    expect((creadas[0] as FilaAuditoria).fecha_hora.getTime()).toBeLessThanOrEqual(
      (autorizadas[0] as FilaAuditoria).fecha_hora.getTime(),
    );
  });

  it('editar audita CLASE_PARTICULAR_ACTUALIZADA con datosAntes y datosDespues de lo que cambió', async () => {
    const clase = await sembrarClase(esc, { estado: 'CREADA', alumnoId: persona.id });

    await editarClaseApi(ctx, esc.cookies.admin, clase.id, { precio: '65', horaInicio: '15:30' });

    const filasActualizadas = await filas(ACCION_CLASE_ACTUALIZADA);
    expect(filasActualizadas).toHaveLength(1);
    const [fila] = filasActualizadas;
    expect(fila).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: clase.id,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA.id,
    });
    expect(fila?.ip).toMatch(IP_RE);
    const antes = datos(fila, 'datos_antes');
    const despues = datos(fila, 'datos_despues');
    expect(String(antes['precio'])).toMatch(PRECIO('50'));
    expect(String(despues['precio'])).toMatch(PRECIO('65'));
    expect(String(antes['horaInicio'])).toMatch(HORA('10:00'));
    expect(String(despues['horaInicio'])).toMatch(HORA('15:30'));
    sinDatosPersonales(fila);
  });

  it('autorizar audita CLASE_PARTICULAR_AUTORIZADA una vez, con el actor, la IP y sin DNI; una autorización repetida no audita otra', async () => {
    const clase = await sembrarClase(esc, { estado: 'CREADA', alumnoId: persona.id });

    await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);
    await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

    const autorizadas = await filas(ACCION_CLASE_AUTORIZADA);
    expect(autorizadas).toHaveLength(1);
    expect(autorizadas[0]).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: clase.id,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA.id,
    });
    expect(autorizadas[0]?.ip).toMatch(IP_RE);
    sinDatosPersonales(autorizadas[0]);
  });

  it('reprogramar audita CLASE_PARTICULAR_REPROGRAMADA con su motivo y los valores de antes y de después', async () => {
    const clase = await sembrarClase(esc, { estado: 'PAGADA', alumnoId: persona.id });

    await reprogramarClaseApi(ctx, esc.cookies.admin, clase.id, {
      ...cuerpoReprogramacion(esc.entrenadorA2.id),
      fecha: '2026-12-17',
      horaInicio: '16:15',
      duracionMinutos: 90,
      motivo: 'La persona no pudo venir',
    });

    const reprogramadas = await filas(ACCION_CLASE_REPROGRAMADA);
    expect(reprogramadas).toHaveLength(1);
    const [fila] = reprogramadas;
    expect(fila).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: clase.id,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA.id,
      motivo: 'La persona no pudo venir',
    });
    expect(fila?.ip).toMatch(IP_RE);
    const antes = JSON.stringify(datos(fila, 'datos_antes'));
    const despues = JSON.stringify(datos(fila, 'datos_despues'));
    for (const viejo of [FECHA_CLASE, '10:00', esc.e.entrenadorA.id]) expect(antes, `antes: ${viejo}`).toContain(viejo);
    for (const nuevo of ['2026-12-17', '16:15', esc.entrenadorA2.id])
      expect(despues, `después: ${nuevo}`).toContain(nuevo);
    expect(despues).toContain('90');
    sinDatosPersonales(fila);
  });

  it('cancelar audita CLASE_PARTICULAR_CANCELADA con su motivo, el actor y la IP', async () => {
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', alumnoId: persona.id });

    await cancelarClaseApi(
      ctx,
      esc.cookies.admin2,
      clase.id,
      cuerpoCancelacion({ motivo: 'La persona viaja esa semana' }),
    );

    const canceladas = await filas(ACCION_CLASE_CANCELADA);
    expect(canceladas).toHaveLength(1);
    expect(canceladas[0]).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: clase.id,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA2.id,
      motivo: 'La persona viaja esa semana',
    });
    expect(canceladas[0]?.ip).toMatch(IP_RE);
    sinDatosPersonales(canceladas[0]);
  });

  it('un rechazo (400, 404 o 409) no audita nada', async () => {
    const creada = await sembrarClase(esc, { estado: 'CREADA' });
    const pagada = await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '15:00' });
    const antes = await instantaneaCompleta(ctx, esc);

    const rechazos = [
      await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, esc.e.entrenadorA.id, { precio: '0' })),
      await crearClaseApi(
        ctx,
        esc.cookies.admin,
        cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: '2026-11-10' }),
      ),
      await editarClaseApi(ctx, esc.cookies.admin, pagada.id, { precio: '60' }),
      await autorizarClaseApi(ctx, esc.cookies.admin, '00000000-0000-4000-8000-000000000000'),
      await reprogramarClaseApi(ctx, esc.cookies.admin, creada.id, cuerpoReprogramacion(esc.e.entrenadorA.id)),
      await cancelarClaseApi(ctx, esc.cookies.admin, pagada.id, cuerpoCancelacion()),
      await cancelarClaseApi(ctx, esc.cookies.admin, creada.id, { motivo: 'a' }),
    ];

    for (const respuesta of rechazos) expect(respuesta.status).toBeGreaterThanOrEqual(400);
    expect(await todas()).toEqual([]);
    expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
  });

  it('un 200 sin cambios no audita: editar con los mismos valores, autorizar una autorizada, reprogramar al mismo horario y cancelar una cancelada', async () => {
    const creada = await sembrarClase(esc, { estado: 'CREADA' });
    const autorizada = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '13:00' });
    const cancelada = await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '15:00' });

    const respuestas = [
      await editarClaseApi(ctx, esc.cookies.admin, creada.id, { precio: creada.precio }),
      await autorizarClaseApi(ctx, esc.cookies.admin, autorizada.id),
      await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        autorizada.id,
        cuerpoReprogramacion(esc.e.entrenadorA.id, { horaInicio: '13:00' }),
      ),
      await cancelarClaseApi(ctx, esc.cookies.admin, cancelada.id, cuerpoCancelacion()),
    ];

    for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await todas()).toEqual([]);
  });

  it('la auditoría de la gestión es de la academia de la sesión: la academia B no tiene filas', async () => {
    await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, esc.e.entrenadorA.id, { autorizar: true }));

    for (const accion of ACCIONES_DE_GESTION) expect(await leerAuditoriaDeAcademia(esc.e.B.id, accion)).toEqual([]);
  });
});
