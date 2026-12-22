# Arquitectura por recorrido

Monorepo pnpm y Turbo. apps/web usa Next.js y React. apps/server usa Express, Socket.IO y Prisma con PostgreSQL. packages/shared contiene contratos TypeScript y reglas compartidas.

- Organización. El panel consulta por HTTP las salas del torneo. El servidor valida la autorización del organizador y serializa cambios por sala.
- Batalla. El cliente recibe el estado según su sesión. El servidor mantiene fases, turnos y planillas, persiste cambios y distribuye vistas por rol.
- Emisión. La página pública lee /api/screen mediante el proxy web. Comprueba este trayecto por separado del socket de la batalla.
- Recuperación. Contrasta memoria del servidor, estado persistido y vista del navegador. Un reinicio de la API exige renovar enlaces de emisión.

[Ubicaciones y símbolos](MAPA-ARCHIVOS.md).
