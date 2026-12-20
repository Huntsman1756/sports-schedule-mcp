# Contribuir a mcpdeportes

¡Gracias por tu interés en contribuir a **mcpdeportes**! Este es un proyecto comunitario open-source bajo licencia MIT orientado a ofrecer calendarios deportivos fiables y de solo lectura a cualquier agente MCP.

## Reglas clave del proyecto

1. **Solo fuentes legales y públicas**: No aceptamos adaptadores basados en *scraping* agresivo ni que eludan protecciones anti-bot o violen términos de servicio.
2. **Sin claves privadas en el repositorio**: Cualquier proveedor que requiera API key debe funcionar bajo modelo **BYOK** (variable de entorno o archivo local ignorado por Git).
3. **Atribución obligatoria**: Cada adaptador debe rellenar `SourceAttribution` respetando la atribución requerida por su proveedor de datos.
4. **Honestidad en horarios**: Nunca conviertas una fecha sin hora confirmada en una hora ficticia `00:00` marcada como `confirmed`. Usa `scheduleStatus: "provisional"` y `startTimeUtc: null`.
5. **Solo lectura**: Todas las herramientas MCP del servidor deben mantenerse estrictamente `readOnlyHint: true`.

## Cómo añadir un nuevo deporte o proveedor

1. Implementa la interfaz `SportsProviderAdapter` definida en `src/types.ts` dentro de `src/providers/<tu-proveedor>.ts`.
2. Regístralo en `src/providers/index.ts` respetando `config.providers.priority`.
3. Añade tests unitarios con `fetchFn` mockeado en `tests/providers.test.ts` (los tests en CI no deben depender de red externa).
4. Actualiza `README.md` y `.env.example` si introduces nuevas variables de entorno.

## Verificación local antes de abrir un PR

```bash
npm run check
npm run build
npm run test:build
npm test
```
