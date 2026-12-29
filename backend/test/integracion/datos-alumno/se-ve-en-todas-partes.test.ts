import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type EscenarioDeAsistencia,
  ponerPagoEnVerificacion,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { rutaAprobacion } from '../../utilidades/escenario-pagos-007b';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import { cambiosAMenor } from '../../utilidades/datos-alumno-042-menores';
import { cuerpoDesde, enviarDatos, leerDatos } from '../../utilidades/datos-alumno-042';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { cookieDeUsuario, dniInventado, pedir } from '../../utilidades/usuarios';

// Criterio 29 (042): después de editar, todo lo que muestra al alumno lee los datos nuevos al momento, el aviso médico del entrenador cambia con la
// ficha y los correos siguientes van a las direcciones nuevas.

let ctx: AppCarnet;

beforeAll(async () => {
  ctx = await crearAppCarnet();
});
afterAll(async () => {
  await ctx?.cerrarTodo();
});

const NUEVOS = {
  nombres: 'Zoraida',
  apellidos: 'Quispe Huaman',
  correo: 'alumna.nueva@ejemplo.test',
  telefono: '911222333',
};
const CORREO_DEL_APODERADO = 'apoderada.nueva@ejemplo.test';

/** El texto de una respuesta, también si es un PDF. */
async function texto(ruta: string, cookie: string): Promise<string> {
  const respuesta = await pedir(ctx.app, 'get', ruta, { cookie })
    .buffer(true)
    .parse((flujo, listo) => {
      const trozos: Buffer[] = [];
      flujo.on('data', (trozo: Buffer) => trozos.push(trozo));
      flujo.on('end', () => listo(null, Buffer.concat(trozos)));
    });
  const cuerpo = respuesta.body as Buffer;
  expect(respuesta.status, `${ruta}: ${cuerpo.toString('utf8').slice(0, 300)}`).toBe(200);
  return String(respuesta.headers['content-type']).includes('application/pdf')
    ? extraerTextoPdf(cuerpo).texto
    : cuerpo.toString('utf8');
}

/** Deja al alumno de noviembre con su pago por Yape en verificación y lo edita entero, pasándolo a menor. */
async function editado(): Promise<{
  esc: EscenarioDeAsistencia;
  alumnoId: string;
  pagoId: string;
  dni: string;
  viejo: { dni: string; nombres: string; apellidos: string };
}> {
  const esc = await prepararEscenarioDeAsistencia(ctx);
  const x = await crearAlumnoDeNoviembre(ctx, esc);
  const { pagoId } = await ponerPagoEnVerificacion(esc, x);
  const secretaria = esc.cookies.secretaria;
  const antes = await leerDatos(ctx.app, x.alumnoId, secretaria);
  const dni = dniInventado();
  const cambios = cambiosAMenor({ alumno: { ...NUEVOS, dni }, fichaMedica: { alergias: 'Penicilina Zq' } });
  cambios.apoderado = { ...cambios.apoderado, correo: CORREO_DEL_APODERADO };
  const respuesta = await enviarDatos(ctx.app, x.alumnoId, cuerpoDesde(antes, cambios), secretaria);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return { esc, alumnoId: x.alumnoId, pagoId, dni, viejo: antes.alumno };
}

describe('criterio 29: los datos nuevos se ven en todas partes', () => {
  it('criterio 29: la ficha, el carnet y su PDF, las listas, los reportes, el ticket, el panel del alumno y el entrenador leen lo nuevo', async () => {
    const { esc, alumnoId, pagoId, dni, viejo } = await editado();
    const { secretaria } = esc.cookies;
    const admin = esc.cookies.admin;
    ctx.correo.mensajes.length = 0;

    // La bandeja de pagos por verificar, antes de aprobar.
    const bandeja = await texto('/api/pagos/pendientes', secretaria);
    expect(bandeja).toContain(pagoId);
    expect(bandeja).toContain(dni);
    expect(bandeja).toContain(NUEVOS.apellidos);
    expect(bandeja).not.toContain(viejo.dni);
    // El reporte de Yape y transferencia lista los pendientes y rechazados.
    const reporte = await texto('/api/reportes/pagos-yape-transferencia', admin);
    expect(reporte).toContain(NUEVOS.apellidos);
    expect(reporte).not.toContain(viejo.apellidos);

    const aprobado = await ctx.http.post(rutaAprobacion(pagoId), {}, { cookie: secretaria });
    expect(aprobado.status, aprobado.texto).toBe(200);
    expect(ctx.correo.mensajes.map((mensaje) => mensaje.para).sort()).toEqual(
      [NUEVOS.correo, CORREO_DEL_APODERADO].sort(),
    );

    const conDni: [string, string][] = [
      [`/api/alumnos/${alumnoId}/ficha`, secretaria],
      [`/api/alumnos/${alumnoId}/carnet`, secretaria],
      [`/api/alumnos/${alumnoId}/carnet/pdf`, secretaria],
      ['/api/solicitudes?estado=CONFIRMADAS', secretaria],
    ];
    for (const [ruta, cookie] of conDni) {
      const cuerpo = await texto(ruta, cookie);
      expect(cuerpo, ruta).toContain(dni);
      expect(cuerpo, ruta).toContain(NUEVOS.apellidos);
      expect(cuerpo, ruta).not.toContain(viejo.dni);
    }

    const lista = await ctx.http.post('/api/alumnos/lista', { texto: dni }, { cookie: secretaria });
    expect(lista.status, lista.texto).toBe(200);
    expect(lista.texto).toContain(alumnoId);
    expect(lista.texto).toContain(NUEVOS.apellidos);

    // El ticket, las mensualidades y estos reportes se comprueban por el nombre.
    for (const [ruta, cookie] of [
      [`/api/pagos/${pagoId}/ticket`, secretaria],
      ['/api/mensualidades', secretaria],
      ['/api/reportes/mensualidades', admin],
    ] as const) {
      const cuerpo = await texto(ruta, cookie);
      expect(cuerpo, ruta).toContain(NUEVOS.apellidos);
      expect(cuerpo, ruta).not.toContain(viejo.apellidos);
    }

    const delEntrenador = await texto(`/api/mis-alumnos/${alumnoId}`, esc.cookies.entrenador);
    expect(delEntrenador).toContain(NUEVOS.apellidos);
    expect(delEntrenador).toContain('Penicilina Zq');
    const horario = JSON.parse(await texto('/api/mi-horario', esc.cookies.entrenador)) as {
      clases: { alumnos: { id: string; avisoMedico: boolean }[] }[];
    };
    const enSuClase = horario.clases.flatMap((clase) => clase.alumnos).filter((alumno) => alumno.id === alumnoId);
    expect(enSuClase.length).toBeGreaterThan(0);
    expect(enSuClase.every((alumno) => alumno.avisoMedico)).toBe(true);
  });

  it('criterio 29: el panel del alumno muestra los datos nuevos con su sesión nueva', async () => {
    const { esc, alumnoId, dni } = await editado();
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT u.id, u.version_token FROM alumnos a JOIN usuarios u ON u.id = a.usuario_id WHERE a.id = $1::uuid',
      [alumnoId],
      { academiaId: esc.e.A.id },
    );
    const cuenta = rows[0] as { id: string; version_token: number };
    const cookie = cookieDeUsuario(
      { id: cuenta.id, academiaId: esc.e.A.id, rol: 'ALUMNO' },
      ctx.reloj.ahora(),
      {},
      cuenta.version_token,
    );

    const panel = await texto('/api/mi-panel', cookie);

    expect(panel).toContain(dni);
    expect(panel).toContain(NUEVOS.apellidos);
  });
});
