// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cuerpoEgreso } from '../../utilidades/caja';
import { cuerpoHorario, rutaHorario } from '../../utilidades/escenario-horario';
import { cuerpoCierre } from '../../utilidades/escenario-cierres';
import {
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoAjuste,
  cuerpoCobro,
  type EscenarioPagos,
  rutaAjuste,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { cuerpoPlan } from '../../utilidades/planes-clases';
import { type AppReportes, crearAppReportes, type RespuestaReporte } from '../../utilidades/reportes';
import {
  NOMBRE_DESCONOCIDA,
  contarRegistros,
  type Detalle,
  detalle,
  esperarDatos,
  exigirRutas036,
  sinCodigosNiIds,
  sql,
  todasLasFilas,
} from './utilidades';

// Criterios 11, 12 y 15: con la API de verdad, todo lo que registran los servicios sale descrito, sin datos que el catálogo no conozca, sin ids, códigos ni DNI.
// Así la forma de los datos sembrados en las demás pruebas no puede alejarse de la que de verdad se guarda.

const RANGO = 'desde=2026-11-01&hasta=2026-11-11';
const DNI_NUEVO = '46464646';

let ctx: AppReportes | undefined;
let e: EscenarioPagos;
let solicitudAlumno: Awaited<ReturnType<typeof sembrarCobrable>>;
let cookies: ReturnType<typeof cookiesDePagos>;
const app = (): AppReportes => ctx!;

const enviar = async (
  metodo: string,
  ruta: string,
  cookie: string,
  cuerpo: unknown,
  estados: number[] = [200, 201],
): Promise<RespuestaReporte> => {
  const r = await app().http.enviar(metodo, ruta, cookie, cuerpo);
  expect(estados, `${metodo} ${ruta}: ${r.texto}`).toContain(r.status);
  return r;
};

beforeAll(async () => {
  ctx = await crearAppReportes({ ahora: AHORA_007 });
  e = await crearEscenarioDePagos();
  cookies = cookiesDePagos(e);
  solicitudAlumno = await sembrarCobrable(e);

  await enviar('POST', '/api/cajas', cookies.secretaria, { claveIdempotencia: randomUUID(), montoInicial: '100.00' });
  const caja = await sql<{ id: string }>(e.A.id, "SELECT id FROM cajas WHERE estado = 'ABIERTA'");
  await enviar(
    'POST',
    rutaAjuste(solicitudAlumno.solicitudId),
    cookies.secretaria,
    cuerpoAjuste('40', 'Descuento por hermanos'),
  );
  await enviar('POST', rutaCobro(solicitudAlumno.solicitudId), cookies.secretaria, cuerpoCobro('40.00'));
  await enviar('POST', `/api/cajas/${caja[0]!.id}/egresos`, cookies.secretaria, cuerpoEgreso());
  await enviar(
    'POST',
    rutaHorario(solicitudAlumno.matriculaId),
    cookies.secretaria,
    cuerpoHorario([e.lunes17.id, e.miercoles.id, e.viernes.id]),
  );
  await enviar('POST', `/api/alumnos/${solicitudAlumno.alumnoId}/carnet/qr`, cookies.admin, {
    claveIdempotencia: randomUUID(),
    motivo: 'Perdió su carnet',
  });
  await enviar('PATCH', '/api/configuracion', cookies.admin, { toleranciaTardanzaMinutos: 15 });
  const creado = await enviar('POST', '/api/usuarios', cookies.admin, {
    dni: DNI_NUEVO,
    nombres: 'Nora',
    apellidos: 'Salas',
    rol: 'SECRETARIA',
  });
  const usuario = creado.body as { usuario?: { id: string }; id?: string };
  const usuarioId = usuario.usuario?.id ?? usuario.id!;
  await enviar('POST', `/api/usuarios/${usuarioId}/desactivar`, cookies.admin, {});
  await enviar('POST', `/api/usuarios/${usuarioId}/reactivar`, cookies.admin, {});
  await enviar('POST', `/api/usuarios/${usuarioId}/restablecer-clave`, cookies.admin, {});
  await enviar('POST', '/api/planes', cookies.admin, cuerpoPlan({ nombre: 'Plan de fin de semana' }));
  const cierre = await enviar('POST', '/api/cierres', cookies.admin, cuerpoCierre({ fecha: '2026-11-23' }));
  const cierreId =
    (cierre.body as { cierre?: { id: string }; id?: string }).cierre?.id ?? (cierre.body as { id: string }).id;
  await enviar('POST', `/api/cierres/${cierreId}/anulacion`, cookies.admin, { motivo: 'Se reprogramó la limpieza' });
});
afterAll(async () => {
  await ctx?.http.cerrar();
  await ctx?.app.close();
});

describe('lo que registra la API de verdad', () => {
  let detalles: Detalle[] = [];

  it('cada registro sale en la lista y en el detalle, descrito y sin nada de más', async () => {
    exigirRutas036(app().app);
    const filas = await todasLasFilas(app(), cookies.admin, RANGO);
    expect(filas).toHaveLength(await contarRegistros(e.A.id));
    for (const fila of filas) {
      expect(fila.operacion, 'una operación sin descripción').not.toBe(NOMBRE_DESCONOCIDA);
      expect(fila.tipo).not.toBe('Otras');
    }
    detalles = [];
    for (const fila of filas) {
      const d = await detalle(app(), cookies.admin, fila.id);
      expect(d.hayOtrosDatos, `${d.operacion}: datos que el catálogo no conoce`).toBe(false);
      sinCodigosNiIds(d);
      for (const prohibido of [
        DNI_NUEVO,
        solicitudAlumno.dni,
        solicitudAlumno.codigo,
        e.adminA.dni,
        e.secretariaA.dni,
      ]) {
        expect(JSON.stringify(d), d.operacion).not.toContain(prohibido);
      }
      detalles.push(d);
    }
    const nombres = new Set(detalles.map((d) => d.operacion));
    for (const esperada of [
      'Abrió la caja',
      'Ajustó el monto de un cobro',
      'Cobro en efectivo',
      'Ingreso en la caja',
      'Egreso de la caja',
      'Cambió el horario de un alumno',
      'Cambió el QR de un alumno',
      'Cambió la configuración',
      'Creó una cuenta',
      'Desactivó una cuenta',
      'Reactivó una cuenta',
      'Restableció una contraseña',
      'Creó un plan',
      'Registró un cierre',
      'Anuló un cierre',
    ]) {
      expect(nombres, esperada).toContain(esperada);
    }
  });

  it('el ajuste de monto, la configuración, la cuenta y la caja dicen lo que pasó', () => {
    exigirRutas036(app().app);
    const de = (operacion: string): Detalle => {
      const d = detalles.find((x) => x.operacion === operacion);
      expect(d, operacion).toBeDefined();
      return d!;
    };
    const ajuste = de('Ajustó el monto de un cobro');
    expect(ajuste.quien).toEqual({ nombre: 'Lucia Benites', rol: 'Secretaria', inactivo: false });
    expect(ajuste.motivo).toEqual({ visible: true, texto: 'Descuento por hermanos' });
    esperarDatos(ajuste.datos, [
      { dato: 'Monto ajustado', antes: 'Sin ajuste', despues: 'S/ 40.00' },
      { dato: 'Total', antes: 'S/ 42.00', despues: 'S/ 40.00' },
    ]);
    esperarDatos(de('Cambió la configuración').datos, [
      { dato: 'Tolerancia de tardanza', antes: /^10( minutos)?$/, despues: /^15( minutos)?$/ },
    ]);
    esperarDatos(de('Creó una cuenta').datos, [
      { dato: 'Rol', despues: 'Secretaria' },
      { dato: 'Estado', despues: 'Activo' },
    ]);
    esperarDatos(de('Abrió la caja').datos, [
      { dato: 'Fecha', despues: '11/11/2026' },
      { dato: 'Monto inicial', despues: 'S/ 100.00' },
    ]);
  });
});
