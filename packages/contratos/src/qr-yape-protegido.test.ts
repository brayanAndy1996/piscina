// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`.
// Actualizada por la 039a (spec 039-cobro, criterio 4; D-43, aprobada por Bryan el 23/12/2026): la vista del seguimiento no trae `esProporcional`.
import { describe, expect, it } from 'vitest';

// Criterios 6.1 y 6.7: `QR_YAPE_LADO_GUARDADO` (1600) y `datosDePagoPublicosSchema` (`datosDePagoSchema` más `qrYape: true` opcional), sin cambiar la configuración. Se cargan de forma dinámica del índice del paquete.

interface Esquema {
  safeParse(valor: unknown): { success: boolean };
}

async function contratos(): Promise<Record<string, unknown>> {
  const indice: Record<string, unknown> = await import('./index');
  return indice;
}

async function esquema(nombre: string): Promise<Esquema> {
  const exportado = (await contratos())[nombre] as Esquema | undefined;
  if (!exportado) throw new Error(`Falta la funcionalidad de la 037b: el paquete de contratos no exporta ${nombre}.`);
  return exportado;
}

describe('criterios 6.1 y 6.7: contratos del QR de Yape', () => {
  it('criterio 6.1: QR_YAPE_LADO_GUARDADO es 1600', async () => {
    expect((await contratos())['QR_YAPE_LADO_GUARDADO']).toBe(1600);
  });

  it('criterio 6.7: datosDePagoPublicosSchema admite qrYape: true, solo o con los demás datos, y su ausencia', async () => {
    const publicos = await esquema('datosDePagoPublicosSchema');

    for (const valido of [{}, { qrYape: true }, { yapeNumero: '987654321', qrYape: true }]) {
      expect(publicos.safeParse(valido).success, JSON.stringify(valido)).toBe(true);
    }
    for (const invalido of [{ qrYape: false }, { qrYape: null }, { qrYape: 'true' }, { otraClave: true }]) {
      expect(publicos.safeParse(invalido).success, JSON.stringify(invalido)).toBe(false);
    }
  });

  it('criterio 6.7: la respuesta de la consulta admite qrYape en academia.datosDePago', async () => {
    const consulta = await esquema('respuestaConsultaSolicitudSchema');
    const respuesta = {
      academia: { nombre: 'Academia A', telefono: null, datosDePago: { qrYape: true } },
      solicitud: {
        estado: 'PENDIENTE_PAGO',
        codigo: 'AQ-7F3K9X',
        creadaEn: '2026-11-11T15:00:00.000Z',
        nombres: 'Lucía',
        plan: { nombre: 'Plan 3 veces' },
        clases: [{ nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
        periodo: { desde: '2026-11', hasta: '2026-11', cantidad: 1 },
        clasesTotales: 5,
        monto: '42.00',
        reservaVenceEn: '2026-11-12T15:00:00.000Z',
        fotoCargada: false,
      },
    };

    const sinQr = { ...respuesta, academia: { nombre: 'Academia A', telefono: null } };
    expect(consulta.safeParse(sinQr).success, 'control: la respuesta de ejemplo es válida sin datos de pago').toBe(
      true,
    );
    expect(consulta.safeParse(respuesta).success).toBe(true);
  });

  it('criterio 6.7: la configuración no cambia: datosDePagoSchema y actualizarConfiguracionSchema no admiten qrYape', async () => {
    expect((await esquema('datosDePagoSchema')).safeParse({ qrYape: true }).success).toBe(false);
    expect((await esquema('actualizarConfiguracionSchema')).safeParse({ qrYape: true }).success).toBe(false);
  });
});
