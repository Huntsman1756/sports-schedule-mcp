# mcpdeportes

Servidor MCP (*Model Context Protocol*) de código abierto y **solo lectura** para consultar calendarios y horarios deportivos desde cualquier agente de IA compatible, distinguiendo de forma explícita entre horarios **confirmados** (`[CONFIRMED]`) y **provisionales** (`[PROVISIONAL]`).

En competiciones como LaLiga, la jornada completa se conoce con meses de antelación, pero la fecha y hora exactas de cada partido suelen confirmarse solo 2 o 3 semanas antes. `mcpdeportes` expone esa distinción (`confirmed`, `provisional`, `postponed`, `cancelled`, `finished`, `live`, `tbd`) junto con la hora local en la zona horaria solicitada, sede y retransmisiones disponibles para que los agentes no presenten una fecha provisional como un horario definitivo.

---

> **Aviso de independencia y naturaleza del proyecto**
>
> `mcpdeportes` es un proyecto comunitario independiente de código abierto (licencia MIT), de **solo lectura**, sin finalidad de suplantación y **sin afiliación, patrocinio ni respaldo** de LaLiga, UEFA, FIFA, RFEF, NBA, ACB, Formula 1, clubes deportivos ni operadores de televisión o plataformas de *broadcasting*.
> Todas las consultas se realizan mediante APIs públicas o credenciales aportadas por el propio usuario (BYOK), sin *scraping* ni redistribución de contenido protegido.

---

## Deportes y proveedores soportados

El MVP está centrado en **fútbol** (*out-of-the-box* con TheSportsDB y opcionalmente Football-Data.org mediante BYOK), sobre una arquitectura preparada para múltiples deportes (`football`, `basketball`, `f1`, `baseball`, `rugby`).

| Proveedor | ID | Configuración requerida | Deportes soportados | Cobertura destacada |
| :--- | :--- | :--- | :--- | :--- |
| **TheSportsDB** | `thesportsdb` | Ninguna por defecto (usa la clave pública de prueba `"123"`, ampliable con `THESPORTSDB_API_KEY`) | `football`, `basketball`, `f1`, `baseball`, `rugby` | Funciona *out-of-the-box*. Competiciones curadas: LaLiga (`4335`), UEFA Champions League (`4480`), Copa del Rey (`4483`), Premier League (`4328`), Serie A (`4332`), Bundesliga (`4331`), NBA (`4387`), Liga ACB (`4408`), Formula 1 (`4370`), MLB (`4424`), Six Nations (`4714`). |
| **Football-Data.org** | `football-data` | Opcional — **BYOK** (`FOOTBALL_DATA_API_KEY`) | `football` | Plan gratuito cubre LaLiga (`PD`), Champions League (`CL`), Premier League (`PL`), Serie A (`SA`), Bundesliga (`BL1`), entre otras. Permite distinguir con precisión partidos `TIMED` (confirmados) frente a `SCHEDULED` (provisionales). |

Orden de prioridad por defecto: `football-data,thesportsdb`. Si `FOOTBALL_DATA_API_KEY` no está definida, el servicio omite `football-data` de forma limpia y utiliza `thesportsdb` automáticamente.

---

## Inicio rápido

Requisitos previos: **Node.js >= 20.0.0**.

```bash
git clone <url-del-repositorio>
cd mcpdeportes
npm install
npm run build
```

### Modo local (`stdio`)

Modo por defecto, pensado para clientes locales (Claude Desktop, Cursor, VS Code, Hermes, etc.):

```bash
npm start
# o directamente tras compilar:
node dist/index.js
```

### Modo remoto (`Streamable HTTP`)

Levanta un servidor HTTP **stateless** compatible con el transporte `Streamable HTTP` de MCP (endpoint MCP en `/mcp` por defecto) junto con un endpoint de comprobación `/health`:

```bash
npm run start:http
# equivalente a:
node dist/index.js --transport http --host 127.0.0.1 --port 3000 --path /mcp
```

Comprobación de estado (`/health`):

```bash
curl http://127.0.0.1:3000/health
```

Respuesta esperada (`200 OK`):

```json
{
  "status": "ok",
  "name": "mcpdeportes",
  "version": "0.1.0",
  "providers": [...]
}
```

> Nota: En modo `Streamable HTTP` stateless las peticiones MCP se envían mediante `POST` al endpoint configurado (`/mcp`). Las peticiones `GET` o `DELETE` sobre `/mcp` devuelven `405 Method Not Allowed`.

---

## Ejemplos de configuración para clientes MCP

Sustituye `/ruta/absoluta/a/mcpdeportes/dist/index.js` por la ruta real donde hayas compilado el proyecto (en Windows, por ejemplo `F:\\_Proyectos\\mcpdeportes\\dist\\index.js`). Si quieres activar Football-Data.org, añade `"FOOTBALL_DATA_API_KEY": "tu_clave"` en el bloque `env`.

### Claude Desktop (`stdio`)

En `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "mcpdeportes": {
      "command": "node",
      "args": ["/ruta/absoluta/a/mcpdeportes/dist/index.js"],
      "env": {
        "MCPDEPORTES_TIMEZONE": "Europe/Madrid"
      }
    }
  }
}
```

### Cursor / VS Code (`stdio` o `Streamable HTTP`)

#### Opción A: `stdio` (`.cursor/mcp.json` o `.vscode/mcp.json`)

```json
{
  "mcpServers": {
    "mcpdeportes": {
      "command": "node",
      "args": ["/ruta/absoluta/a/mcpdeportes/dist/index.js"],
      "env": {
        "MCPDEPORTES_TIMEZONE": "Europe/Madrid"
      }
    }
  }
}
```

> En VS Code (`.vscode/mcp.json` bajo `servers`), añade `"type": "stdio"` si tu versión lo requiere.

#### Opción B: `Streamable HTTP` (servidor remoto o en segundo plano)

Con `mcpdeportes` ejecutándose mediante `npm run start:http`:

```json
{
  "mcpServers": {
    "mcpdeportes": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp"
    }
  }
}
```

### OpenAI / ChatGPT / clientes MCP remotos (`Streamable HTTP`)

Para clientes remotos que se conectan mediante URL pública HTTPS (por ejemplo, detrás de un *reverse proxy* TLS o túnel apuntando al servidor iniciado con `--transport http`):

```text
https://tu-dominio.ejemplo/mcp
```

- Método de transporte: **Streamable HTTP** (`POST` JSON-RPC sobre `/mcp`, modo stateless, con cabeceras CORS habilitadas).
- Endpoint de verificación de salud: `GET https://tu-dominio.ejemplo/health`.
- Al tratarse de herramientas declaradas como `readOnlyHint: true`, el cliente puede mostrar claramente que no realizan escrituras ni acciones destructivas.

### Hermes / agentes MCP genéricos

Ejemplo para `~/.hermes/config.yaml` o cualquier agente genérico compatible con MCP por `stdio` o `Streamable HTTP`:

```yaml
mcp_servers:
  mcpdeportes:
    command: node
    args:
      - /ruta/absoluta/a/mcpdeportes/dist/index.js
    env:
      MCPDEPORTES_TIMEZONE: Europe/Madrid
      # FOOTBALL_DATA_API_KEY: "" # Opcional (BYOK)
```

O por HTTP remoto:

```yaml
mcp_servers:
  mcpdeportes:
    url: http://127.0.0.1:3000/mcp
```

---

## Referencia de configuración

La precedencia de configuración sigue el orden: **flags CLI > variables de entorno > archivo JSON (`MCPDEPORTES_CONFIG`) > valores por defecto**.

### Variables de entorno (`.env.example`)

| Variable | Por defecto | Descripción |
| :--- | :--- | :--- |
| `MCPDEPORTES_TRANSPORT` | `stdio` | Modo de transporte: `stdio` (agentes locales) o `http` (servidor remoto Streamable HTTP). |
| `MCPDEPORTES_HOST` | `127.0.0.1` | Host de escucha en modo HTTP. |
| `MCPDEPORTES_PORT` | `3000` | Puerto de escucha en modo HTTP (`1`–`65535`). |
| `MCPDEPORTES_HTTP_PATH` | `/mcp` | Ruta del endpoint MCP en modo HTTP (debe empezar por `/`). |
| `MCPDEPORTES_TIMEZONE` | `Europe/Madrid` | Zona horaria IANA por defecto para mostrar la hora local de los eventos. |
| `MCPDEPORTES_CACHE_TTL_SCHEDULES` | `900` | TTL en segundos para caché de calendarios/eventos (mínimo `10`). |
| `MCPDEPORTES_CACHE_TTL_METADATA` | `21600` | TTL en segundos para caché de competiciones y equipos (mínimo `60`). |
| `MCPDEPORTES_PROVIDERS` | `football-data,thesportsdb` | Lista separada por comas con el orden de prioridad de los proveedores. |
| `FOOTBALL_DATA_API_KEY` | *(vacía)* | Clave API opcional de Football-Data.org (modelo BYOK). No publiques nunca claves reales. |
| `THESPORTSDB_API_KEY` | `123` | Clave API de TheSportsDB (por defecto usa la clave pública de prueba `"123"`). |
| `MCPDEPORTES_CONFIG` | *(vacía)* | Ruta opcional a un archivo de configuración JSON que sobrescribe los valores por defecto. |

### Flags CLI (`src/index.ts`)

| Flag | Descripción |
| :--- | :--- |
| `--transport <stdio\|http>` | Modo de transporte (por defecto: `stdio`). |
| `--host <host>` | Host HTTP de escucha (por defecto: `127.0.0.1`). |
| `--port <port>` | Puerto HTTP de escucha (por defecto: `3000`, entero `1`–`65535`). |
| `--path <path>` | Ruta del endpoint HTTP MCP (por defecto: `/mcp`). |
| `--config <file>` | Ruta al archivo de configuración JSON. |
| `--timezone <tz>` | Zona horaria IANA por defecto (por defecto: `Europe/Madrid`). |
| `-h`, `--help` | Muestra la ayuda CLI y finaliza. |

### Archivo de configuración JSON (`MCPDEPORTES_CONFIG` / `--config`)

Puedes pasar un archivo JSON validado por `AppConfigSchema` (`src/config.ts`):

```json
{
  "transport": "http",
  "defaultTimezone": "Europe/Madrid",
  "http": {
    "host": "127.0.0.1",
    "port": 3000,
    "path": "/mcp"
  },
  "cache": {
    "scheduleTtlSeconds": 900,
    "metadataTtlSeconds": 21600,
    "maxEntries": 1000
  },
  "providers": {
    "priority": ["football-data", "thesportsdb"],
    "footballData": {
      "baseUrl": "https://api.football-data.org/v4"
    },
    "theSportsDb": {
      "apiKey": "123",
      "baseUrl": "https://www.thesportsdb.com/api/v1/json"
    }
  }
}
```

> Recomendación de seguridad: pasa `FOOTBALL_DATA_API_KEY` o claves privadas por variable de entorno en lugar de guardarlas en archivos JSON versionados.

---

## Herramientas MCP disponibles

Todas las herramientas registradas exponen las **anotaciones oficiales de seguridad MCP** correspondientes a servicios de consulta externa de solo lectura:

- `readOnlyHint: true`
- `destructiveHint: false`
- `idempotentHint: true`
- `openWorldHint: true`

| Herramienta | Descripción | Parámetros | Anotaciones MCP |
| :--- | :--- | :--- | :--- |
| `list_competitions` | Lista las competiciones y ligas disponibles en los proveedores configurados. | `sport` (`"football" \| "basketball" \| "f1" \| "baseball" \| "rugby"`, opcional, defecto `"football"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `search_teams` | Busca equipos por nombre para obtener su identificador con prefijo de proveedor (`team_id`). | `query` (`string`, obligatorio, mín. 2 caracteres); `sport` (opcional, defecto `"football"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_team_schedule` | Obtiene próximos partidos o resultados recientes de un equipo, marcando `[CONFIRMED]` frente a `[PROVISIONAL]`. | `team_id` (`string`, opcional, ej. `"football-data:86"` o `"thesportsdb:133738"`); `team_name` (`string`, opcional — debe indicarse `team_id` o `team_name`); `sport` (opcional, defecto `"football"`); `from_date` (`YYYY-MM-DD`, opcional); `to_date` (`YYYY-MM-DD`, opcional); `confirmed_only` (`boolean`, opcional, defecto `false`); `limit` (`1`–`50`, opcional, defecto `15`); `timezone` (IANA, opcional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_competition_schedule` | Obtiene el calendario de una competición o jornada, diferenciando horarios `[CONFIRMED]` y `[PROVISIONAL]`. | `competition_id` (`string`, obligatorio, ej. `"football-data:PD"` o `"thesportsdb:4335"`); `sport` (opcional, defecto `"football"`); `round` (`string`, opcional, ej. `"31"`); `from_date` (`YYYY-MM-DD`, opcional); `to_date` (`YYYY-MM-DD`, opcional); `confirmed_only` (`boolean`, opcional, defecto `false`); `limit` (`1`–`100`, opcional, defecto `20`); `timezone` (IANA, opcional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_event_details` | Consulta el detalle de un partido/evento concreto: estado de confirmación, hora local/UTC, sede, marcador y retransmisiones. | `event_id` (`string`, obligatorio, ej. `"football-data:497410"` o `"thesportsdb:2051234"`); `timezone` (IANA, opcional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |

---

## Cómo añadir un nuevo deporte o adaptador de proveedor

La arquitectura separa el servicio MCP de las fuentes de datos mediante la interfaz `SportsProviderAdapter` definida en `src/types.ts`:

```ts
export interface SportsProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly attribution: string;
  readonly supportedSports: readonly Sport[];

  isConfigured(): boolean;
  listCompetitions(sport?: Sport): Promise<ProviderResult<Competition[]>>;
  searchTeams(query: string, sport?: Sport): Promise<ProviderResult<Team[]>>;
  getTeamSchedule(teamId: string, options?: ...): Promise<ProviderResult<SportEvent[]>>;
  getCompetitionSchedule(competitionId: string, options?: ...): Promise<ProviderResult<SportEvent[]>>;
  getEventDetails(eventId: string): Promise<ProviderResult<SportEvent | null>>;
}
```

Pasos recomendados:

1. **Para ampliar deportes**: añade el identificador del deporte a `SUPPORTED_SPORTS` en `src/types.ts` (por ejemplo, si necesitas un deporte adicional a `football`, `basketball`, `f1`, `baseball`, `rugby`) y mapea sus competiciones en el adaptador correspondiente.
2. **Para añadir un nuevo proveedor**:
   - Crea un archivo en `src/providers/<proveedor>.ts` implementando `SportsProviderAdapter` y usando IDs con espacio de nombres (`"<id-proveedor>:<id-nativo>"`).
   - Mapea explícitamente el estado de confirmación del proveedor a `ScheduleStatus` (`confirmed`, `provisional`, `postponed`, `cancelled`, `finished`, `live`, `tbd`) e incluye una explicación en `scheduleStatusReason`.
   - Registra el adaptador en `createProviders()` dentro de `src/providers/index.ts` y, si necesita parámetros o clave propia, añádelos en `src/config.ts` y `.env.example`.

---

## Atribución de datos y notas legales

- **TheSportsDB**: Los datos procedentes de este adaptador se obtienen de la API pública de [TheSportsDB](https://www.thesportsdb.com) (`"Sports data provided by TheSportsDB (https://www.thesportsdb.com)"`), incluyendo la atribución correspondiente en cada respuesta MCP. La clave pública `"123"` está pensada para pruebas y desarrollo; para uso intensivo o comercial, consulta los términos y niveles de acceso de TheSportsDB.
- **Football-Data.org (política BYOK)**: `mcpdeportes` no incluye ni distribuye claves de [Football-Data.org](https://www.football-data.org). Cada usuario u operador debe aportar su propia clave (`FOOTBALL_DATA_API_KEY`, *Bring Your Own Key*) y respetar los límites de peticiones y términos de uso de su plan (`"Football data provided by the Football-Data.org API (https://www.football-data.org)"`).
- **Sin *scraping***: El servidor no realiza *web scraping* ni elude controles de acceso; únicamente consume endpoints JSON documentados.
- **Sin logotipos ni recursos gráficos con copyright**: El servidor trabaja exclusivamente con metadatos textuales y estructurados (nombres, fechas, horarios, sedes y canales). No descarga, almacena ni redistribuye escudos de clubes, emblemas de competiciones ni imágenes protegidas por derechos de autor.

## Licencia

Distribuido bajo licencia [MIT](LICENSE). Copyright (c) 2026 mcpdeportes contributors.
