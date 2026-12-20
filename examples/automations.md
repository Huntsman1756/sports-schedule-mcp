# Ejemplos de flujos

## Partidos del Barça esta semana

1. `search_teams({"query":"Barcelona","sport":"football"})` y seleccionar el resultado del FC Barcelona.
2. `get_team_schedule({"team_id":"<ID devuelto>","sport":"football","from_date":"2026-12-21","to_date":"2026-12-27","timezone":"Europe/Madrid"})`.
3. Resumir los partidos y conservar las etiquetas `[CONFIRMED]` o `[PROVISIONAL]`.

## Preparar recordatorio

Consultar el partido con `get_team_schedule`. Si el usuario solicita un recordatorio, usar la integración de calendario del agente para crear un evento con rival y hora local confirmada. Si solo hay fecha provisional, explicar esa incertidumbre antes de programar una hora. El MCP no ejecuta la creación.

## Importar calendario de una liga

Encontrar una competición con `list_competitions({"sport":"football"})`; usar su ID real en `export_schedule_ics({"competition_id":"<ID devuelto>","sport":"football","from_date":"2026-12-21","to_date":"2027-01-03","timezone":"Europe/Madrid"})`. Ofrecer el ICS o enlace generado para importación. Los IDs y la cobertura dependen de proveedores configurados.
