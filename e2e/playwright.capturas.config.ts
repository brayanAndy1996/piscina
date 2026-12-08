import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Configuración aparte de las capturas de pantalla (spec 021, criterio 46; DT-11). Reutiliza la de las E2E (servidores de la API y la web contra la base de
// pruebas, superadmin de las pruebas, almacén temporal y Chromium) y solo cambia lo que busca (`./capturas`) y cómo informa. `npm test` no la usa: las
// capturas no corren en la integración continua. Se ejecutan con `npm run capturas -w @aquagestion/e2e -- <etiqueta>` (ver `capturas/ejecutar.mjs`).
export default defineConfig({
  ...base,
  testDir: './capturas',
  forbidOnly: false,
  retries: 0,
  reporter: [['list']],
  // El recorrido completo (siembra, entrada de cada rol y unas 100 capturas) es una sola prueba larga.
  timeout: 15 * 60_000,
});
