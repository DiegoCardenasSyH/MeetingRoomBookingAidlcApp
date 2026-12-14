# Meeting Room Booking — Monorepo

Estructura npm workspaces (rama `integration/monorepo`):

- `apps/api/` — aplicación Fastify; módulos de negocio de las Units de servicio (u1-auth, u2-room, u4-booking, u5-audit).
- `packages/scheduling/` — librería `@mrbooking/scheduling` (u3-scheduling); funciones puras, link en build time.
- Configuración compartida de TypeScript, ESLint y Vitest en la raíz.
- Un único `package-lock.json` en la raíz.
- `dist/`, `coverage/` y `node_modules/` excluidos del control de versiones.

## Comandos (desde la raíz)

```bash
npm install        # resuelve todos los workspaces, regenera el lockfile único
npm test           # vitest workspace: todas las Units
npm run typecheck  # tsc -b
npm run lint       # eslint
```
