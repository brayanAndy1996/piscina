// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { instantaneaTotal } from '../../utilidades/escenario-agenda';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { conRetencion, IP_RE, llenarClase } from '../../utilidades/inscripciones';
import {
  ACCION_ASIGNADAS,
  ACCION_QUITADAS,
  alumnoDeMarzo,
  type AlumnoExtra,
  auditoriasDe,
  cambiarExtras,
  enLima,
  type Escenario045,
  extrasApi,
  extrasDe,
  extrasVigentesDe,
  JUE25,
  LUN22,
  MAR23,
  MARZO,
  pedir,
  prepararEscenarioDe045,
  resumen,
  SAB27,
  sembrarExtra,
  sesiones,
} from './utilidades';

// Criterio 21 (crítico, RN-22): cada clase pedida lleva su clave. Repetir el pedido completo responde 200 con el estado actual, sin escribir ni quitar otra vez; una clave ya usada con otra clase, fecha o alumno, o un pedido que
// mezcla claves usadas y nuevas, 409 `CLAVE_YA_USADA`. `CLASES_EXTRA_ASIGNADAS` y `CLASES_EXTRA_QUITADAS` (entidad `matricula`) guardan quién, cuándo, la IP, el alumno, cada fecha y clase; sin DNI.
// Criterio 6: la clave se decide antes que los rechazos de negocio.

const AHORA = enLima(LUN22, '10:00');

describe('idempotencia y auditoría de las clases extra (criterio 21)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const secretaria = (instante = AHORA) => sesiones(ctx, esc, instante).secretaria;
  const enviar = (
    a: AlumnoExtra,
    cuerpo: { asignar?: ReturnType<typeof pedir>[]; quitar?: string[] },
    instante = AHORA,
  ) => cambiarExtras(ctx, secretaria(instante), a.alumnoId, cuerpo);
  const dos = () => [pedir(esc.jueves18.id, JUE25), pedir(esc.c.id, SAB27)];
  const alumno = () => alumnoDeMarzo(esc, { usadas: 4, nombres: 'Ximena', apellidos: 'Paredes Luna' });

  it('repetir el pedido completo responde 200 con el estado actual y no escribe ni audita otra vez', async () => {
    const a = await alumno();
    const pedidas = dos();
    const primera = await enviar(a, { asignar: pedidas });
    const antes = await instantaneaTotal(esc);

    const repetida = await enviar(a, { asignar: pedidas });

    expect(primera.status, primera.texto).toBe(201);
    expect(repetida.status, repetida.texto).toBe(200);
    expect(
      extrasApi(repetida)
        .clasesExtra.map((x) => x.id)
        .sort(),
    ).toEqual(
      extrasApi(primera, 201)
        .clasesExtra.map((x) => x.id)
        .sort(),
    );
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('repetir un pedido que asignó y quitó responde 200 y no quita ni asigna otra vez', async () => {
    const a = await alumno();
    const vieja = await sembrarExtra(esc, a, esc.e.martes.id, MAR23);
    const cuerpo = { asignar: dos(), quitar: [vieja] };
    expect((await enviar(a, cuerpo)).status).toBe(201);
    const antes = await instantaneaTotal(esc);

    const repetida = await enviar(a, cuerpo);

    expect(repetida.status, repetida.texto).toBe(200);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('la clave se decide antes que las reglas: repetir responde 200 aunque el alumno ya esté inactivo, la hora llena o la clase haya pasado', async () => {
    const a = await alumno();
    const pedidas = dos();
    expect((await enviar(a, { asignar: pedidas })).status).toBe(201);
    await llenarClase(A(), esc.jueves18.id, esc.e.plan.id, 19, { mes: MARZO, ahora: AHORA });
    const despues = await enviar(a, { asignar: pedidas }, enLima('2027-03-30', '10:00'));
    await cambiarAlumno(a.academiaId, a.alumnoId, { estado: 'INACTIVO' });

    const inactivo = await enviar(a, { asignar: pedidas });

    expect([despues.status, inactivo.status], inactivo.texto).toEqual([200, 200]);
    expect(await extrasDe(a)).toHaveLength(2);
  });

  it.each([
    ['otra clase', (clave: string) => pedir(esc.e.martes.id, MAR23, clave)],
    ['otra fecha', (clave: string) => pedir(esc.jueves18.id, '2027-03-18', clave)],
  ])('una clave ya usada con %s responde 409 CLAVE_YA_USADA y no escribe', async (_nombre, otra) => {
    const a = await alumno();
    const clave = randomUUID();
    expect((await enviar(a, { asignar: [pedir(esc.jueves18.id, JUE25, clave)] })).status).toBe(201);
    const antes = await instantaneaTotal(esc);

    const respuesta = await enviar(a, { asignar: [otra(clave)] });

    expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('la clave de otro alumno, y un pedido que mezcla claves usadas y nuevas, 409 CLAVE_YA_USADA', async () => {
    const a = await alumno();
    const otro = await alumno();
    const usada = pedir(esc.jueves18.id, JUE25);
    expect((await enviar(a, { asignar: [usada] })).status).toBe(201);
    const antes = await instantaneaTotal(esc);

    const ajena = await enviar(otro, { asignar: [usada] });
    const mezclada = await enviar(a, { asignar: [usada, pedir(esc.c.id, SAB27)] });

    expect([resumen(ajena), resumen(mezclada)]).toEqual([
      [409, 'CLAVE_YA_USADA'],
      [409, 'CLAVE_YA_USADA'],
    ]);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('el mismo pedido dos veces a la vez: 201 y 200, una sola fila por clase y una sola auditoría', async () => {
    const a = await alumno();
    const pedidas = dos();
    const cookie = secretaria();
    const uno = () => cambiarExtras(ctx, cookie, a.alumnoId, { asignar: pedidas });

    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: A(),
      retener: async (retenedor) => {
        await retenedor.consultar(`SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE`, [
          A(),
          a.alumnoId,
        ]);
      },
      enviar: [uno, uno],
      enOrden: true,
      liberar: 'COMMIT',
    });

    expect(todasEsperaron, resultados.map((r) => r.texto.slice(0, 200)).join(' / ')).toBe(true);
    expect(resultados.map((r) => r.status)).toEqual([201, 200]);
    expect(await extrasVigentesDe(a)).toHaveLength(2);
    expect(await auditoriasDe(A(), ACCION_ASIGNADAS)).toHaveLength(1);
  });

  it('CLASES_EXTRA_ASIGNADAS guarda quién, cuándo, la IP, la matrícula, el alumno y cada fecha y clase, sin DNI ni nombres', async () => {
    const a = await alumno();

    expect((await enviar(a, { asignar: dos() })).status).toBe(201);

    const filas = await auditoriasDe(A(), ACCION_ASIGNADAS);
    expect(filas.length).toBeGreaterThanOrEqual(1);
    for (const fila of filas) {
      expect(fila).toMatchObject({
        entidad: 'matricula',
        entidad_id: a.matriculaId,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
      });
      expect(fila.ip).toMatch(IP_RE);
      expect(fila.fecha_hora).toBeInstanceOf(Date);
    }
    const texto = JSON.stringify(filas);
    for (const dato of [a.alumnoId, JUE25, SAB27, esc.jueves18.id, esc.c.id]) expect(texto).toContain(dato);
    for (const dato of [a.dni, 'Ximena', 'Paredes', a.token]) expect(texto).not.toContain(dato);
    expect(await auditoriasDe(A(), ACCION_QUITADAS)).toEqual([]);
  });

  it('CLASES_EXTRA_QUITADAS guarda quién, la IP, la matrícula, el alumno y la fecha y la clase de la quitada', async () => {
    const a = await alumno();
    const extra = await sembrarExtra(esc, a, esc.e.martes.id, MAR23);

    const admin = sesiones(ctx, esc, AHORA).admin;
    expect((await cambiarExtras(ctx, admin, a.alumnoId, { quitar: [extra] })).status).toBe(200);

    const filas = await auditoriasDe(A(), ACCION_QUITADAS);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      entidad: 'matricula',
      entidad_id: a.matriculaId,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA.id,
    });
    expect(filas[0]?.ip).toMatch(IP_RE);
    const texto = JSON.stringify(filas);
    for (const dato of [a.alumnoId, MAR23, esc.e.martes.id]) expect(texto).toContain(dato);
    expect(texto).not.toContain(a.dni);
  });
});
