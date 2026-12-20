---
name: sports-schedule-mcp
description: Consulta horarios deportivos y clasificaciones, distingue las fechas provisionales y exporta partidos a tu calendario.
---

# Sports schedule skill

## Instrucciones para el agente

Usa `sports-schedule-mcp` para consultar calendarios deportivos, clasificaciones y exportaciones iCalendar. Responde en el idioma del usuario. Antes de asumir que una fecha incluye hora confirmada, conserva la etiqueta del servidor: `[CONFIRMED]` es hora confirmada y `[PROVISIONAL]` es fecha provisional. Muestra zona horaria cuando esté disponible y aclara si el proveedor no devuelve hora.

### Consulta de un equipo

1. Llama a `search_teams` con `query` y el deporte, por ejemplo `football`.
2. Si hay varias coincidencias, pregunta cuál quiere el usuario; no elijas por él.
3. Usa el `team_id` devuelto en `get_team_schedule`, con fechas ISO `YYYY-MM-DD` y `timezone` IANA, por ejemplo `Europe/Madrid`.
4. Resume rivales, fecha, hora local y estado. No conviertas una fecha provisional en hora confirmada.

### Liga, clasificación y calendario

Usa `list_competitions` para encontrar el identificador de competición disponible; después llama a `get_competition_schedule` o `get_competition_standings`. No inventes IDs ni prometas cobertura: depende de proveedores y credenciales configuradas.

### Recordatorios y eventos

`export_schedule_ics` devuelve contenido iCalendar y enlaces de Google Calendar. Presenta el resultado para que el usuario lo importe. Si pide que se cree un recordatorio o evento, usa la integración de calendario del agente, comprueba los datos requeridos y crea el evento allí. Este servidor es de solo lectura y no programa recordatorios por sí mismo. Para eventos de inicio incierto, solicita confirmación o indica claramente que la fecha es provisional.

## Configuración

Requiere Node.js 20+. Desde el repositorio: `npm ci` y `npm run build`. Configura el MCP local con comando `node` y argumento absoluto `dist/index.js`; consulta el README para ejemplos por cliente. Football-Data.org requiere `FOOTBALL_DATA_API_KEY`; sin ella funcionan los proveedores disponibles sin clave.

## Verificación y uso por terminal

Comprueba que `node dist/index.js tools` incluye `list_competitions` y verifica la misma herramienta en el cliente tras recargarlo. Sin cliente MCP, ejecuta `node dist/index.js call list_competitions -` y envía `{"sport":"basketball"}` por la entrada estándar. Lee `structuredContent` cuando está disponible y comprueba `isError`.
