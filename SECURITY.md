# Política de Seguridad

## Alcance

`mcpdeportes` es un servidor MCP **de solo lectura** diseñado para consultar calendarios deportivos desde fuentes públicas o APIs oficiales mediante credenciales aportadas por el usuario (BYOK).

## Buenas prácticas de despliegue

- **Nunca publiques API keys privadas** (como `FOOTBALL_DATA_API_KEY` o claves de pago de `TheSportsDB`) en repositorios públicos ni en capturas de logs.
- Cuando ejecutes el servidor en modo remoto (`--transport http`), enlázalo a `127.0.0.1` detrás de un proxy inverso (Caddy, Nginx, Cloudflare, etc.) con TLS y *rate limiting* adecuados si lo expones a internet.

## Reporte de vulnerabilidades

Si encuentras una vulnerabilidad de seguridad (por ejemplo, fuga de credenciales en logs/respuestas, DoS en el servidor HTTP o validación insuficiente):

1. **No** abras un issue público con detalles explotables.
2. Utiliza la pestaña **Security → Advisories → Report a vulnerability** de este repositorio en GitHub para reportarlo de forma privada.
3. Incluye pasos mínimos para reproducir el problema y la versión afectada.
