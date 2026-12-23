// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlumnoSembrado042,
  type CambiosDelCuerpo042,
  CLAVE_ELEGIDA,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  fotoDeDatos,
  leerDatos,
  type OpcionesAlumno042,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  cookieDelIngreso,
  detalles,
  ingresar,
  putDatos,
  type Resp,
  resumen,
} from '../../utilidades/datos-alumno-042-dni';
import {
  type AppInscripciones,
  camposConError,
  type EscenarioInscripcion,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba, dniInventado, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 16: el DNI nuevo es único en la academia; `detalles.en` dice dónde está y nunca quién. El del apoderado puede repetirse con
// el de otros, pero no ser el del alumno. El DNI que solo existe en otra academia lo cubre el criterio 7.

let ctx: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;
let x: AlumnoSembrado042;

beforeAll(async () => {
  ctx = await crearApp042();
  app = ctx.app;
});
afterAll(async () => {
  await ctx?.http.cerrar();
});
beforeEach(async () => {
  e = await crearEscenario042();
  x = await sembrarAlumno042(e, { menor: true });
});

const s = () => cookie042(e.secretariaA);

async function enviar(alumno: AlumnoSembrado042, cambios: CambiosDelCuerpo042): Promise<Resp> {
  return putDatos(app, alumno.id, cuerpoDesde(await leerDatos(app, alumno.id, s()), cambios), s());
}

const OTRA_PERSONA = { nombres: 'Zenobia', apellidos: 'Quillahuaman Ticona' };

/** Intenta poner `dni` a X (con otro cambio en el mismo envío) y exige el 409 sin escribir ni decir quién. */
async function exigirEnUso(
  dni: string,
  en: 'ALUMNO' | 'INSCRIPCION' | 'PERSONAL',
  quien: string[] = [],
): Promise<void> {
  const cookieDeX = cookieDelIngreso(await ingresar(ctx.http, x.dni, CLAVE_ELEGIDA));
  const leidos = await leerDatos(app, x.id, s());
  const antes = await fotoDeDatos(e.A.id);

  const respuesta = await putDatos(app, x.id, cuerpoDesde(leidos, { alumno: { dni, telefono: '911222333' } }), s());

  expect(resumen(respuesta), respuesta.texto).toEqual([409, 'DNI_EN_USO']);
  expect(detalles(respuesta)).toEqual({ en });
  for (const dato of [OTRA_PERSONA.nombres, OTRA_PERSONA.apellidos, ...quien]) {
    expect(respuesta.texto, 'la respuesta no dice de quién es').not.toContain(dato);
  }
  expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  expect((await ctx.http.get('/api/sesion', { cookie: cookieDeX })).status).toBe(200);
}

describe('criterio 16: el DNI ya lo tiene otra persona de la academia', () => {
  it.each<[string, OpcionesAlumno042]>([
    ['un alumno activo', {}],
    ['un alumno vencido', { estado: 'ALUMNO_VENCIDO' }],
    ['un alumno inactivo', { estado: 'INACTIVO' }],
    ['un alumno sin cuenta', { cuenta: 'ninguna' }],
  ])('criterio 16: de %s: 409 DNI_EN_USO con en ALUMNO', async (_caso, opciones) => {
    const otro = await sembrarAlumno042(e, { ...OTRA_PERSONA, ...opciones });

    await exigirEnUso(otro.dni, 'ALUMNO', [otro.id]);
  });

  it.each<[string, OpcionesAlumno042]>([
    ['con su solicitud pendiente', {}],
    ['sin solicitud', { solicitud: 'ninguna' }],
  ])('criterio 16: de un CLIENTE %s: en INSCRIPCION', async (_caso, opciones) => {
    const otro = await sembrarAlumno042(e, { ...OTRA_PERSONA, estado: 'CLIENTE', ...opciones });

    await exigirEnUso(otro.dni, 'INSCRIPCION', [otro.id]);
  });

  it.each(['PENDIENTE_PAGO_VENCIDA', 'VENCIDA', 'CANCELADA'] as const)(
    'criterio 16: de un CLIENTE con la solicitud %s: en INSCRIPCION',
    async (estado) => {
      const otro = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [], estado, ...OTRA_PERSONA });

      await exigirEnUso(otro.dni, 'INSCRIPCION', [otro.alumnoId, otro.codigo]);
    },
  );

  it.each([
    ['una secretaria', 'SECRETARIA', 'ACTIVO'],
    ['un entrenador', 'ENTRENADOR', 'ACTIVO'],
    ['un administrador', 'ADMIN', 'ACTIVO'],
    ['un entrenador inactivo', 'ENTRENADOR', 'INACTIVO'],
  ] as const)('criterio 16: de %s: en PERSONAL', async (_caso, rol, estado) => {
    const otro: UsuarioDePrueba = await crearUsuarioDePrueba({ academiaId: e.A.id, rol, estado, ...OTRA_PERSONA });

    await exigirEnUso(otro.dni, 'PERSONAL', [otro.id]);
  });

  it('criterio 16: el DNI de la propia secretaria que edita: en PERSONAL', async () => {
    await exigirEnUso(e.secretariaA.dni, 'PERSONAL', [e.secretariaA.id]);
  });
});

describe('criterio 16: el DNI del apoderado', () => {
  it('criterio 16: el DNI nuevo del alumno puede ser el del apoderado de otra persona', async () => {
    const otro = await sembrarAlumno042(e, { menor: true });
    const n = otro.datos.apoderado!.dni;

    const respuesta = await enviar(x, { alumno: { dni: n } });

    expect(respuesta.status, respuesta.texto).toBe(200);
  });

  it.each<[string, () => Promise<string> | string]>([
    ['un alumno', async () => (await sembrarAlumno042(e)).dni],
    ['otro apoderado', async () => (await sembrarAlumno042(e, { menor: true })).datos.apoderado!.dni],
    ['una secretaria', () => e.secretariaA.dni],
  ])('criterio 16: el del apoderado puede repetirse con el de %s', async (_caso, dni) => {
    const repetido = await dni();

    const respuesta = await enviar(x, { apoderado: { dni: repetido } });

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect((await leerDatos(app, x.id, s())).apoderado?.dni).toBe(repetido);
  });

  const casos: [string, (alumno: AlumnoSembrado042) => CambiosDelCuerpo042][] = [
    ['se pone al apoderado el DNI del alumno', (a) => ({ apoderado: { dni: a.dni } })],
    ['se pone al alumno el DNI del apoderado', (a) => ({ alumno: { dni: a.datos.apoderado!.dni } })],
    [
      'se envía el mismo DNI nuevo en los dos',
      () => {
        const n = dniInventado();
        return { alumno: { dni: n }, apoderado: { dni: n } };
      },
    ],
  ];

  it.each(casos)('criterio 16: si %s, 400 en apoderado.dni sin escribir', async (_caso, cambios) => {
    const leidos = await leerDatos(app, x.id, s());
    const antes = await fotoDeDatos(e.A.id);

    const respuesta = await putDatos(app, x.id, cuerpoDesde(leidos, cambios(x)), s());

    expect(resumen(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(camposConError(respuesta)).toContain('apoderado.dni');
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });
});
