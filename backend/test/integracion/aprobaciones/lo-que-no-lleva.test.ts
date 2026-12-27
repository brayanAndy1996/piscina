// spec: 041-entrenador-aprobaciones (pruebas protegidas)
// Actualizada por la 035b (spec 035-asistencia-entrenadores, criterio 28, P-7, aprobada por Bryan el 27/12/2026): el inventario de rutas del entrenador suma «Mi asistencia» (`GET /api/mi-horario/mi-asistencia`), que tampoco puede traer datos de alumnos.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sinNinguno } from '../../utilidades/escenario-entrenador';
import { crearEvaluacionSembrada } from '../../utilidades/escenario-evaluaciones';
import { type DatosSembrados, sembrarDatosSensibles } from '../../utilidades/escenario-panel';
import { insertarHorariosDeClases } from '../../utilidades/horarios';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import {
  cuerpoComentario,
  cuerpoEvaluacion,
  cuerpoRecomendacion,
  type Escenario041,
  RUTA_BUSCAR,
  RUTA_MIS_PROPUESTAS,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaMiAlumno,
  rutaMisComentarios,
  rutaRecomendar,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';
import { rutasRegistradas } from '../../utilidades/usuarios';

// 041a, criterio 4 (crítico; Ley 29733): con textos únicos sembrados en los campos del alumno, el apoderado, la ficha médica, los consentimientos, el QR, un
// pago y la auditoría, ninguna ruta que el entrenador puede llamar (`/api/mis-alumnos/…`, `/api/mi-horario/…`, `/api/mis-propuestas`, el reporte de sus clases)
// trae DNI, fecha de nacimiento, teléfonos, correos, dirección, grado, tipo de sangre, seguro, contacto de emergencia, parentesco, pagos, tokens, claves de
// archivo ni las clases del alumno con otro entrenador. Los errores y el registro técnico, tampoco.
// X1 y X2 están, además de en su clase, en `c2b` (jueves 19:00, de E2): es la clase «con otro entrenador».

/** Lo que el entrenador sí ve: los tres datos médicos y el nombre del apoderado. */
const VISIBLES = /^(ENFERMEDAD-UNICA|ALERGIA-UNICA|MEDICAMENTO-UNICO|ApodNombre|ApodApellido)/;
/** Los montos sembrados no se buscan en el registro técnico: allí podrían coincidir con un tiempo de respuesta. */
const MONTOS = /^[0-9]+\.[0-9]+$/;

interface Peticion {
  nombre: string;
  esperado: number;
  enviar: () => Promise<RespuestaApi>;
}

describe('lo que ninguna respuesta del entrenador lleva (041a, criterio 4)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: Escenario041;
  let cookie: string;
  let textos: string[];
  let identificadores: string[];

  async function sembrarSensibles(alumno: AlumnoDeAsistencia, n: number, nacimiento: string): Promise<DatosSembrados> {
    const datos = await sembrarDatosSensibles(esc, alumno, { n, conApoderado: true });
    const contexto = { academiaId: alumno.academiaId };
    const parametros = [alumno.academiaId, alumno.alumnoId];
    await ejecutarComo(
      'propietario',
      `UPDATE alumnos SET fecha_nacimiento = '${nacimiento}', grado_colegio = 'SECUNDARIA_4'::grado_colegio
        WHERE academia_id = $1::uuid AND id = $2::uuid`,
      parametros,
      contexto,
    );
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET tipo_sangre = 'AB_NEGATIVO'::tipo_sangre WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      parametros,
      contexto,
    );
    await ejecutarComo(
      'propietario',
      `UPDATE apoderados SET parentesco = 'OTRO_APODERADO'::parentesco WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      parametros,
      contexto,
    );
    await ejecutarComo(
      'propietario',
      `INSERT INTO auditoria (academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_despues, motivo, ip)
       VALUES ($1::uuid, now(), 'USUARIO'::tipo_actor, $3::uuid, 'PRUEBA_041', 'alumno', $2, $4::jsonb, $5, '203.0.113.9')`,
      [...parametros, esc.e.secretariaA.id, `{"nota":"DATO-AUDITORIA-UNICO-${n}"}`, `AUDITORIA-UNICA-${n}`],
      contexto,
    );
    await insertarHorariosDeClases(alumno.academiaId, alumno.matriculaId, [esc.c2b.id]);
    datos.textos.push(
      alumno.dni,
      nacimiento,
      'SECUNDARIA_4',
      'AB_NEGATIVO',
      'OTRO_APODERADO',
      `AUDITORIA-UNICA-${n}`,
      `DATO-AUDITORIA-UNICO-${n}`,
      alumno.token,
      alumno.tokenSeguimiento,
      alumno.codigoSolicitud,
      '203.0.113.9',
    );
    datos.identificadores.push(esc.c2b.id);
    return datos;
  }

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'debug', destinoRegistro: destino });
    esc = await sembrarEscenario041(ctx);
    const deX1 = await sembrarSensibles(esc.x1, 1, '2013-08-17');
    const deX2 = await sembrarSensibles(esc.x2, 2, '2012-03-23');
    await crearEvaluacionSembrada(esc.e.A.id, { alumnoId: esc.x2.alumnoId, entrenadorId: esc.E2.id });
    textos = [...new Set([...deX1.textos, ...deX2.textos])].filter((texto) => !VISIBLES.test(texto));
    const permitidos = new Set([esc.x1.alumnoId, esc.x2.alumnoId, esc.c1.id]);
    identificadores = [...new Set([...deX1.identificadores, ...deX2.identificadores, esc.c2.id])].filter(
      (id) => !permitidos.has(id),
    );
    cookie = sesiones041(ctx, esc).e1;
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const get = (ruta: string) => () => ctx.http.get(ruta, { cookie });
  const post = (ruta: string, cuerpo: unknown) => () => ctx.http.post(ruta, cuerpo, { cookie });
  const put = (ruta: string, cuerpo: unknown) => () => ctx.http.enviar('PUT', ruta, { cookie, cuerpo });

  /** Todas las rutas del entrenador, primero las que escriben (para que «Mis propuestas» y las lecturas tengan qué mostrar). */
  function peticionesCorrectas(): Peticion[] {
    const delAlumno = (nombre: string, id: string, esDeSuClase: boolean): Peticion[] => [
      { nombre: `PUT evaluación de ${nombre}`, esperado: 200, enviar: put(rutaEvaluacion(id), cuerpoEvaluacion()) },
      {
        nombre: `POST recomendación de ${nombre}`,
        esperado: 201,
        enviar: post(rutaRecomendar(id), cuerpoRecomendacion()),
      },
      {
        nombre: `POST comentario de ${nombre}`,
        esperado: 201,
        enviar: post(rutaMisComentarios(id), cuerpoComentario()),
      },
      { nombre: `ficha de ${nombre}`, esperado: 200, enviar: get(rutaMiAlumno(id)) },
      { nombre: `evaluaciones de ${nombre}`, esperado: 200, enviar: get(rutaEvaluaciones(id)) },
      { nombre: `comentarios de ${nombre}`, esperado: 200, enviar: get(rutaMisComentarios(id)) },
      {
        nombre: `asistencia de ${nombre}`,
        esperado: esDeSuClase ? 200 : 404,
        enviar: get(`${rutaMiAlumno(id)}/asistencias`),
      },
    ];
    return [
      ...delAlumno('X1', esc.x1.alumnoId, true),
      ...delAlumno('X2', esc.x2.alumnoId, false),
      { nombre: 'buscar Primera', esperado: 200, enviar: post(RUTA_BUSCAR, { texto: 'Primera' }) },
      { nombre: 'buscar Segunda', esperado: 200, enviar: post(RUTA_BUSCAR, { texto: 'Segunda' }) },
      { nombre: 'mi horario', esperado: 200, enviar: get('/api/mi-horario') },
      { nombre: 'mi QR', esperado: 200, enviar: get('/api/mi-horario/qr') },
      { nombre: 'mi asistencia', esperado: 200, enviar: get('/api/mi-horario/mi-asistencia?mes=2026-11') },
      { nombre: 'mis clases particulares', esperado: 200, enviar: get('/api/mi-horario/clases-particulares') },
      { nombre: 'cierres de mis clases', esperado: 200, enviar: get('/api/mi-horario/cierres') },
      { nombre: 'mis recuperaciones', esperado: 200, enviar: get('/api/mi-horario/recuperaciones') },
      { nombre: 'asistencia de hoy', esperado: 200, enviar: get('/api/mi-horario/asistencia-de-hoy') },
      { nombre: 'mis propuestas', esperado: 200, enviar: get(RUTA_MIS_PROPUESTAS) },
      { nombre: 'opciones del reporte', esperado: 200, enviar: get('/api/reportes/opciones-asistencia') },
      { nombre: 'reporte de mis clases', esperado: 200, enviar: get('/api/reportes/asistencia-general') },
    ];
  }

  function peticionesConError(): Peticion[] {
    const x1 = esc.x1.alumnoId;
    const x2 = esc.x2.alumnoId;
    return [
      { nombre: 'ficha de un CLIENTE', esperado: 404, enviar: get(rutaMiAlumno(esc.cliente.alumnoId)) },
      { nombre: 'ficha de un INACTIVO', esperado: 404, enviar: get(rutaMiAlumno(esc.inactivo.alumnoId)) },
      { nombre: 'ficha de B', esperado: 404, enviar: get(rutaMiAlumno(esc.xB.alumnoId)) },
      {
        nombre: 'asistencia con un mes mal escrito',
        esperado: 400,
        enviar: get(`${rutaMiAlumno(x1)}/asistencias?mes=x`),
      },
      {
        nombre: 'evaluación de otro mes',
        esperado: 409,
        enviar: put(rutaEvaluacion(x2), cuerpoEvaluacion({ mes: '2026-10' })),
      },
      {
        nombre: 'evaluación con un campo de más',
        esperado: 400,
        enviar: put(rutaEvaluacion(x2), cuerpoEvaluacion({ estado: 'CONFIRMADA' })),
      },
      {
        nombre: 'recomendación repetida',
        esperado: 409,
        enviar: post(rutaRecomendar(x2), cuerpoRecomendacion({ nivelPropuesto: 'BASICO' })),
      },
      {
        nombre: 'comentario corto',
        esperado: 400,
        enviar: post(rutaMisComentarios(x2), cuerpoComentario({ texto: 'a' })),
      },
      { nombre: 'buscar con otra clave', esperado: 400, enviar: post(RUTA_BUSCAR, { texto: 'Primera', pagina: 2 }) },
    ];
  }

  async function enviarTodas(peticiones: Peticion[]): Promise<[string, RespuestaApi][]> {
    const respuestas: [string, RespuestaApi][] = [];
    for (const { nombre, esperado, enviar } of peticiones) {
      const respuesta = await enviar();
      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(esperado);
      respuestas.push([nombre, respuesta]);
    }
    return respuestas;
  }

  it('la lista de arriba cubre todas las rutas registradas de `/api/mis-alumnos`, `/api/mi-horario` y `/api/mis-propuestas`, y las nuevas existen', () => {
    const registradas = rutasRegistradas(ctx.app)
      .map(([metodo, ruta]) => `${metodo} ${ruta.replace(/:\w+/g, ':id')}`)
      .filter((ruta) => /^\w+ \/api\/(mis-alumnos|mi-horario|mis-propuestas)(\/|$)/.test(ruta));
    const cubiertas = [
      'GET /api/mis-alumnos/:id',
      'GET /api/mis-alumnos/:id/asistencias',
      'GET /api/mis-alumnos/:id/evaluaciones',
      'PUT /api/mis-alumnos/:id/evaluacion',
      'POST /api/mis-alumnos/:id/recomendacion-nivel',
      'GET /api/mis-alumnos/:id/comentarios',
      'POST /api/mis-alumnos/:id/comentarios',
      'POST /api/mis-alumnos/buscar',
      'GET /api/mi-horario',
      'GET /api/mi-horario/qr',
      'GET /api/mi-horario/mi-asistencia',
      'GET /api/mi-horario/clases-particulares',
      'GET /api/mi-horario/cierres',
      'GET /api/mi-horario/recuperaciones',
      'GET /api/mi-horario/asistencia-de-hoy',
      'GET /api/mis-propuestas',
    ];

    expect([...registradas].sort()).toEqual([...cubiertas].sort());
  });

  it('ninguna respuesta correcta lleva nada de lo sembrado fuera de los tres datos médicos y el nombre del apoderado, ni las clases con otro entrenador', async () => {
    const respuestas = await enviarTodas(peticionesCorrectas());

    expect(textos.length, 'se sembraron los textos únicos').toBeGreaterThan(30);
    for (const [nombre, respuesta] of respuestas) {
      sinNinguno(respuesta.texto, textos, nombre);
      sinNinguno(respuesta.texto, identificadores, nombre);
      sinNinguno(
        respuesta.texto,
        ['"horaInicio":"17:00"', '"horaInicio":"19:00"'],
        `${nombre}: la hora de una clase de E2`,
      );
    }
    // Control: lo que sí puede ver está en la ficha de X2, así que la prueba no pasa con cuerpos vacíos.
    const fichaDeX2 = respuestas.find(([nombre]) => nombre === 'ficha de X2')?.[1].texto ?? '';
    for (const visible of ['ALERGIA-UNICA-2', 'ENFERMEDAD-UNICA-2', 'MEDICAMENTO-UNICO-2', 'ApodNombre2Zq']) {
      expect(fichaDeX2).toContain(visible);
    }
  });

  it('los errores tampoco llevan datos, ni siquiera el nombre de los alumnos que no son visibles', async () => {
    const respuestas = await enviarTodas(peticionesConError());

    for (const [nombre, respuesta] of respuestas) {
      sinNinguno(respuesta.texto, textos, nombre);
      sinNinguno(respuesta.texto, identificadores, nombre);
      sinNinguno(
        respuesta.texto,
        ['Cliente Zq', 'Inactiva Zq', 'Forastera Zq', esc.cliente.dni, esc.inactivo.dni, esc.xB.dni, 'Alergia Unica'],
        nombre,
      );
    }
  });

  it('el registro técnico en debug no lleva nada de lo sembrado, ni nombres, ni datos médicos, ni el texto de un comentario o de una búsqueda', async () => {
    lineas.length = 0;
    const comentarioUnico = 'COMENTARIO-UNICO-DEL-REGISTRO';
    await ctx.http.post(rutaMisComentarios(esc.x2.alumnoId), cuerpoComentario({ texto: comentarioUnico }), { cookie });
    await enviarTodas([
      { nombre: 'ficha de X2', esperado: 200, enviar: get(rutaMiAlumno(esc.x2.alumnoId)) },
      { nombre: 'ficha de X1', esperado: 200, enviar: get(rutaMiAlumno(esc.x1.alumnoId)) },
      { nombre: 'evaluaciones', esperado: 200, enviar: get(rutaEvaluaciones(esc.x2.alumnoId)) },
      { nombre: 'mis propuestas', esperado: 200, enviar: get(RUTA_MIS_PROPUESTAS) },
      { nombre: 'buscar', esperado: 200, enviar: post(RUTA_BUSCAR, { texto: 'BusquedaUnicaDelRegistro' }) },
      ...peticionesConError().filter((peticion) => peticion.esperado !== 409),
    ]);

    expect(lineas.length, 'el registro en debug tiene líneas de estas peticiones').toBeGreaterThan(0);
    const registro = lineas.join('\n');
    sinNinguno(
      registro,
      [
        ...textos.filter((texto) => !MONTOS.test(texto) && texto !== '203.0.113.9'),
        'ALERGIA-UNICA',
        'ENFERMEDAD-UNICA',
        'MEDICAMENTO-UNICO',
        'ApodNombre',
        'ApodApellido',
        'Ximena',
        'Xavier',
        'Primera Zq',
        'Segunda Zq',
        comentarioUnico,
        'BusquedaUnicaDelRegistro',
        esc.x1.matriculaId,
        esc.x2.matriculaId,
      ],
      'registro técnico',
    );
  });
});
