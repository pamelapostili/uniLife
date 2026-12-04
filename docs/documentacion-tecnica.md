# UniLife — Documentación técnica

Aplicación web progresiva (PWA) · Aplicaciones Web Progresivas · Universidad Tecnológica de Puebla

## Índice

1. [Descripción del proyecto](#1-descripción-del-proyecto)
2. [Problema y propuesta de valor](#2-problema-y-propuesta-de-valor)
3. [Tecnologías](#3-tecnologías)
4. [Arquitectura](#4-arquitectura)
5. [Funcionalidades](#5-funcionalidades)
6. [La app como PWA: las 12 características](#6-la-app-como-pwa-las-12-características)
7. [Base de datos](#7-base-de-datos)
8. [Seguridad](#8-seguridad)
9. [Pruebas](#9-pruebas)
10. [Instalación y despliegue](#10-instalación-y-despliegue)
11. [Referencias](#11-referencias)

---

## 1. Descripción del proyecto

UniLife es una red social para estudiantes universitarios. Reúne en una sola app los foros de la comunidad, los chats privados, los grupos por intereses, un mapa de compañeros cercanos y el horario de clases. Funciona en el navegador y se puede instalar en el celular o en la computadora como cualquier otra app.

## 2. Problema y propuesta de valor

**Problema.** Muchos estudiantes solo conocen a las personas de su salón. Los avisos, los clubes y los eventos están repartidos entre varios grupos de WhatsApp y páginas de Facebook, y no hay un lugar para encontrar a gente de la misma universidad con los mismos intereses.

**Propuesta.** UniLife conecta a los estudiantes de la misma universidad:

- Encuentras compañeros cercanos y personas con tus mismos intereses.
- Te unes a grupos (amigos, clubes de lectura y deporte, retos).
- Conversas en chats privados con fotos y video. Para evitar el spam, un desconocido primero tiene que enviarte una solicitud de mensaje.
- Tienes tu horario a la mano: lo escaneas con una foto.

El modelo de costos y retorno está en `uniLife_Finanzas.xlsx`.

## 3. Tecnologías

| Capa | Tecnología | Uso |
|---|---|---|
| Interfaz | React Native + Expo (SDK 56) + react-native-web | Un solo código para web, Android e iOS |
| Navegación | Expo Router | Cada pantalla tiene su propia URL |
| Backend | Supabase | Base de datos PostgreSQL, autenticación, almacenamiento y tiempo real |
| IA | Supabase Edge Functions + Gemini | Escaneo de horario y asistente |
| PWA | Web App Manifest + Service Worker | Instalación, uso sin conexión, notificaciones |
| Servidor local | `serve` | Sirve el build web de producción en `localhost` |

## 4. Arquitectura

```
Navegador / app instalada
   │  (localhost)
   ├── serve: sirve la app (index.html, JS, manifest, sw.js)
   │      └── Service worker: caché de la app e imágenes, página sin conexión
   └── Supabase
          ├── Auth (correo, teléfono, Google)
          ├── PostgreSQL con RLS (datos)
          ├── Realtime (mensajes y solicitudes al instante)
          ├── Storage (avatars, chat-media)
          └── Edge Functions (IA: escanear-horario, ia-unilife)
```

## 5. Funcionalidades

| Módulo | Qué hace | Pantalla |
|---|---|---|
| Cuenta | Registro e inicio de sesión con correo, teléfono o Google | `login.tsx` |
| Perfil | Foto, carrera, intereses y ubicación | `perfil.tsx`, `usuario/[id].tsx` |
| Foros | Publicar, responder, dar me gusta, editar y borrar lo propio | `foros.tsx`, `[id].tsx` |
| Grupos | Citas, socializar, amigos, clubes de lectura y deporte, retos | `grupo/[categoria].tsx` |
| Seguir | Seguidores y seguidos | `lib/follows.ts` |
| Chats | Mensajes en tiempo real (editar y borrar), con fotos y video | `chats.tsx`, `chat/[id].tsx` |
| Solicitudes | Un desconocido debe pedir permiso antes de escribirte | `notificaciones.tsx` |
| Cercanos | Mapa y lista de estudiantes cerca de ti | `cercanos.tsx` |
| Horario | Clases por día; escaneo de foto, captura o PDF del horario con IA | `horario.tsx` |
| Profesores | Fichas académicas publicadas por administración; materias detectadas por nombre, profesor, grado, grupo y tutor, con código/Classroom individual | `profesores-admin.tsx`, `sql/profesores.sql` |
| Asistente IA | Consejo del día según tus intereses, por qué conectar con cada persona sugerida e ideas para iniciar un chat | `index.tsx`, `chat/[id].tsx`, `lib/ia.ts` |

## 6. La app como PWA: las 12 características

Archivos de la PWA:

| Archivo | Qué hace |
|---|---|
| `public/manifest.json` | Define el nombre, los íconos y los colores; la app abre en ventana propia y tiene accesos directos |
| `public/sw.js` | Service worker con la caché y las notificaciones |
| `public/offline.html` | Página que se muestra sin conexión |
| `public/index.html` | Etiquetas de instalación y registro del service worker |
| `public/serve.json` | Encabezados de seguridad del servidor |
| `src/components/PwaBanner.tsx` | Avisos de instalar, nueva versión, sin conexión y notificaciones |

| # | Característica | Cómo la cumple UniLife | Evidencia en Inspeccionar (F12) |
|---|---|---|---|
| 1 | Progresiva | Funciona en cualquier navegador moderno | Abrir en Chrome, Edge, Firefox y Safari |
| 2 | Adaptable | El diseño se ajusta al celular, la tablet y la PC | Modo dispositivo (Ctrl+Shift+M) |
| 3 | Independiente de la conexión | El service worker guarda la app y las imágenes | Network → Offline y recargar |
| 4 | Similar a una app | Barra de pestañas fija, ventana propia sin barra del navegador | App instalada |
| 5 | Siempre actualizada | Al publicar una versión aparece «Hay una nueva versión» | Application → Service Workers |
| 6 | Segura | Contexto seguro (`localhost`) y encabezados de seguridad | Network → Headers de la petición |
| 7 | Descubrible | Manifest, meta descripción y vista previa al compartir | Application → Manifest |
| 8 | Reactivable | Notificaciones de mensajes y solicitudes nuevas | Permitir notificaciones y minimizar la app |
| 9 | Instalable | Botón «Instalar UniLife»; en iPhone: Compartir → Agregar a inicio | Application → Manifest → Installability |
| 10 | Enlazable | Cada pantalla tiene su URL (`/chats`, `/foros`, `/usuario/…`) | Copiar y abrir un enlace |
| 11 | Rápida | El código se guarda en caché y las imágenes se reutilizan | Application → Cache Storage |
| 12 | Usa el dispositivo | Cámara, galería y ubicación | Pantallas de chat y Cercanos |

**Estrategias de caché del service worker**

| Contenido | Estrategia |
|---|---|
| Páginas | Primero la red. Sin internet se muestra la última versión guardada |
| Código de la app | Primero la caché. Los archivos llevan un hash en el nombre, así que nunca quedan desactualizados |
| Imágenes | Se muestran desde la caché y se actualizan en segundo plano |
| Datos de Supabase | Nunca se guardan en caché |

## 7. Base de datos

PostgreSQL en Supabase con 12 tablas y 2 buckets de archivos.

| Tabla | Para qué sirve | Relaciones |
|---|---|---|
| `profiles` | Datos del usuario (nombre, avatar, intereses, ubicación) | `id` → `auth.users` |
| `foros` | Publicaciones | `user_id` → usuario |
| `respuestas` | Comentarios de un foro | `foro_id` → `foros` |
| `likes_foros` | Me gusta | `foro_id` → `foros`, `user_id` → usuario |
| `chats` | Conversaciones | — |
| `chat_participants` | Quién está en cada chat | `chat_id` → `chats`, `user_id` → usuario |
| `messages` | Mensajes, fotos y videos | `chat_id` → `chats`, `sender_id` → usuario |
| `message_requests` | Solicitudes para chatear | `sender_id`, `receiver_id` → usuario; `chat_id` → `chats` |
| `follows` | Seguidores | `follower_id`, `followed_id` → usuario |
| `horario_clases` | Clases de cada estudiante con grado, grupo y tutor extraídos del encabezado | `user_id` → usuario |
| `profesores` | Fichas académicas, datos de asesoría y materias (`materias_info`) con código y enlace de Classroom | `actualizado_por` → usuario |
| `profesores_admins` | Cuentas autorizadas para crear y editar fichas de profesores | `user_id` → `auth.users` |
| `materias_detectadas` | Catálogo sin duplicados de materia, profesor, grado, grupo y tutor; visible a administradores | `clave` → combinación normalizada de materia y sección |

**Storage:** `avatars` (fotos de perfil) y `chat-media` (fotos y videos de los chats).

**Tiempo real:** los chats y las solicitudes usan Supabase Realtime, así que un cambio en la base de datos aparece al instante en la app.

> Evidencia: captura del Schema Visualizer de Supabase (Database → Schema Visualizer).

## 8. Seguridad

| Medida | Cómo se implementa |
|---|---|
| Contexto seguro | La app se sirve en `localhost`, que el navegador trata como seguro (requisito del service worker). Los encabezados de `serve.json` protegen contra clickjacking y detección de tipos |
| Contraseñas cifradas | Supabase Auth las guarda con bcrypt. La app nunca ve la contraseña guardada |
| Contraseña robusta | 8 o más caracteres con mayúscula, minúscula, número y símbolo; sin secuencias ni contraseñas comunes (`src/lib/password.ts`) |
| Sesiones | Token JWT que se renueva automáticamente |
| Límite de intentos | Después de 5 intentos fallidos, el inicio de sesión se bloquea 2 minutos (`src/lib/loginLimiter.ts`). Supabase además limita las peticiones en su servidor |
| Autorización (RLS) | Políticas de seguridad por fila: cada usuario solo lee y edita lo suyo, y solo el autor edita o borra su foro (`sql/*.sql`) |
| Administración de profesores | Solo cuentas agregadas por responsable desde Supabase pueden editar las fichas; estudiantes solo consultan fichas publicadas |
| Anti-spam | Los desconocidos necesitan una solicitud aceptada para escribirte |
| Secretos | La clave de Gemini vive en los secretos de Edge Functions, no en la app |
| Encabezados | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` (`public/serve.json`) |
| CSRF | No aplica: la sesión se envía como token en el encabezado `Authorization`, no en cookies, así que otro sitio no puede usarla |
| Privacidad | Aviso de privacidad enlazado en el registro |

## 9. Pruebas

| # | Prueba | Resultado esperado | Resultado |
|---|---|---|---|
| 1 | La app tiene manifest válido | Sin errores en Application → Manifest | ✅ Correcto (Edge, 27/11/2026) |
| 2 | La app es instalable | 0 errores de instalabilidad | ✅ Correcto (Edge, 27/11/2026) |
| 3 | El service worker se activa | Estado «activated» y la página es controlada | ✅ Correcto (Edge, 27/11/2026) |
| 4 | Uso sin conexión | Con Network → Offline la app carga y muestra «Sin conexión» | ✅ Correcto (Edge, 27/11/2026) |
| 5 | Encabezados de seguridad | `nosniff`, `DENY` y `Permissions-Policy` en la respuesta | ✅ Correcto (servidor local) |
| 6 | Registro con contraseña débil | La app la rechaza y explica por qué | ☐ Por probar |
| 7 | 5 intentos de login fallidos | Bloqueo de 2 minutos | ☐ Por probar |
| 8 | Mensaje en tiempo real | Llega al otro usuario sin recargar | ☐ Por probar |
| 9 | Notificación con la app minimizada | Aparece una notificación del sistema | ☐ Por probar |
| 10 | Usuario A intenta editar el foro de B | La base de datos lo impide (RLS) | ☐ Por probar |
| 11 | Instalación en PC | Ícono en la pantalla de inicio o en el menú; abre en ventana propia | ☐ Por probar |
| 12 | Escanear una foto de horario | Las clases aparecen con materia, día y hora para revisarlas antes de guardar | ✅ Correcto: 10 de 10 clases, receso ignorado (02/12/2026) |
| 13 | Consejo del día en Inicio | Aparece un consejo relacionado con tus intereses | ✅ Correcto, con razones para conectar en cada persona (02/12/2026) |
| 14 | Chat nuevo → «Ideas para romper el hielo» | Aparecen 3 mensajes; al tocar uno se copia a la caja de texto | ☐ Por probar |

> Agrega una captura de cada prueba como evidencia.

**Capturas de la IA en la app**

| Inicio: consejo del día | Inicio: por qué conectar |
|---|---|
| ![Consejo del día con IA](capturas/02-inicio-consejo-ia.png) | ![Razones para conectar](capturas/03-inicio-razones-ia.png) |

| Horario: la IA lee la foto | Horario: revisión antes de guardar |
|---|---|
| ![Escaneando horario](capturas/05-horario-escaneando.png) | ![Revisión del horario escaneado](capturas/06-horario-revision-ia.png) |

![Pantalla de inicio de sesión](capturas/01-login.png)

## 10. Instalación y despliegue

**Desarrollo**

```bash
npm install
npx expo start --web
```

**Producción (local)**

```bash
npx expo export --platform web
npx serve -s dist -l 5055
```

Después abre `http://localhost:5055` en Chrome o Edge. Todo lo que está en `public/` (manifest, sw.js, íconos, serve.json) se copia automáticamente a `dist`.

**Funciones de IA (Supabase Edge Functions)**

1. Saca una clave gratis de Gemini en https://aistudio.google.com → *Get API key*.
2. Publica las funciones y guarda la clave:

```bash
npx supabase login
npx supabase link --project-ref xyyhianihpeutfvuuwfr
npx supabase functions deploy escanear-horario
npx supabase functions deploy ia-unilife
npx supabase secrets set GEMINI_API_KEY=tu_clave
```

**Publicar una versión nueva**

1. Si cambiaste `public/sw.js`, sube `VERSION`.
2. Vuelve a generar el build y a levantar `serve`.
3. Los usuarios verán el aviso «Hay una nueva versión».

**Instalar la app**

| Dispositivo | Cómo instalarla |
|---|---|
| Android (Chrome) | Botón «Instalar» del aviso, o menú ⋮ → Instalar app |
| iPhone (Safari) | Compartir → Agregar a pantalla de inicio |
| PC (Chrome o Edge) | Ícono de instalar en la barra de direcciones |

> En celular la instalación solo aparece si la app se abre desde un enlace HTTPS. Con el servidor local se instala en la PC.

## 11. Referencias

Expo. (s. f.). *Expo documentation*. Recuperado el 27 de noviembre de 2026, de https://docs.expo.dev

Google. (s. f.). *Progressive Web Apps*. web.dev. Recuperado el 27 de noviembre de 2026, de https://web.dev/explore/progressive-web-apps

Mozilla. (s. f.). *Aplicaciones web progresivas*. MDN Web Docs. Recuperado el 27 de noviembre de 2026, de https://developer.mozilla.org/es/docs/Web/Progressive_web_apps

OWASP Foundation. (2021). *OWASP Top 10: 2021*. https://owasp.org/Top10/

Supabase. (s. f.). *Row Level Security*. Recuperado el 27 de noviembre de 2026, de https://supabase.com/docs/guides/database/postgres/row-level-security

W3C. (s. f.). *Web Application Manifest*. Recuperado el 27 de noviembre de 2026, de https://www.w3.org/TR/appmanifest/
