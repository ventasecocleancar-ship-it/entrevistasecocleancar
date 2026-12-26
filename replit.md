# Ecoclean Car · Preentrevista

Aplicación para recibir postulaciones con preguntas laborales cronometradas y revisar las respuestas desde un panel privado.

## Run & Operate

- Usa los workflows administrados `artifacts/ecoclean-preentrevista: web` y `artifacts/api-server: API Server` para ejecutar la aplicación y la API.
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — aplicar cambios de esquema a la base de desarrollo
- Configuración necesaria: PostgreSQL, Clerk administrado por Replit, `ADMIN_EMAIL`, `NOTIFICATION_EMAIL` y la integración Gmail conectada.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: Vite para la aplicación web; esbuild para la API

## Where things live

- `artifacts/ecoclean-preentrevista/src/App.tsx` — flujo de postulantes y panel privado de selección.
- `artifacts/ecoclean-preentrevista/src/index.css` — estilos visuales de Ecoclean.
- `artifacts/api-server/src/routes/preinterview/` — endpoints, preguntas iniciales, acceso administrativo y avisos por correo.
- `lib/api-spec/openapi.yaml` — fuente de verdad del contrato de API.
- `lib/db/src/schema/preinterview.ts` — preguntas, sesiones, respuestas y mensajes privados de postulantes.

## Architecture decisions

- Los plazos y borradores se guardan en PostgreSQL; cada sesión conserva una copia de sus preguntas para que los cambios posteriores no alteren una evaluación activa.
- Las páginas de postulantes son públicas; la administración requiere una sesión Clerk cuyo correo principal coincida con `ADMIN_EMAIL`.
- Las respuestas se guardan antes de un único intento de aviso por Gmail. El panel muestra el estado del correo y conserva las respuestas si el envío falla.
- Las preguntas evalúan conductas laborales observables; no son una prueba clínica ni un diagnóstico psicológico.

## Product

- Las personas postulantes deben completar todos los campos de datos y adjuntar la carta de recomendación y el certificado de antecedentes antes de responder preguntas cronometradas; los archivos adicionales son opcionales.
- Las respuestas se guardan automáticamente, se pueden recuperar al volver a cargar la página y avanzan al vencer el tiempo o cuando la persona decide continuar antes.
- Administración puede enviar invitaciones por Gmail después de revisar destinatario, cargo, duración y enlace.
- Las personas postulantes deben consentir el envío por Gmail de los documentos requeridos antes de iniciar la evaluación; los archivos no se almacenan en la plataforma.
- El equipo de Ecoclean puede editar preguntas y tiempos, revisar postulaciones y consultar el estado del aviso por correo.
- El chat empieza deshabilitado. Solo administración puede habilitarlo para una postulación completada, después de seleccionar a la persona; mientras esté cerrado, la persona postulante no puede leer ni enviar mensajes. Administración también puede quitar el acceso.
- El enlace de conversación usa un token separado de la evaluación; los mensajes quedan guardados y no se notifican por correo.

## User preferences

- Mantener el formulario y el panel de administración en español de Chile.
- Permitir editar preguntas y el tiempo asignado a cada una.
- Pedir respuestas personales sin IA ni ayuda externa. El tiempo puede desalentar el uso de ayuda, pero no demostrar que no se usó.
- Enviar las respuestas y documentos de postulantes a `reclutamientoecocleancar@gmail.com`.

## Gotchas

- Ejecuta la generación de API después de cada cambio en `lib/api-spec/openapi.yaml`.
- Los tokens de sesión de postulantes se ocultan en los logs de API; no agregues registros de cuerpos ni tokens.
- Usa los workflows administrados para la vista previa: proporcionan el puerto y la ruta base de cada artefacto.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
