# 🎨 DibujaYa!

Juego web multijugador en tiempo real de dibujo y adivinanza estilo **Draw Something / Pictionary + Scrabble**, pensado para salas privadas de **2 a 4 jugadores** y hasta **12 espectadores** (con soporte dedicado para **Modo TV / Proyector**).

---

## ✨ Características Principales

### 🕹️ 6 Modos de Juego
Configurables desde el lobby antes de iniciar la partida:

1. **🎯 Clásico**
   - Un dibujante elige entre **2 palabras** (Fácil `+100 pts` o Difícil `+200 pts`, con 1 cambio por turno) y los demás adivinan usando un rack de **12 fichas tipo Scrabble** (con botón de mezcla, teclado físico, bomba eliminadora de distractores `-25%` y bonus por velocidad).
2. **🤝 Dibujo Colaborativo** *(mínimo 3 jugadores)*
   - **2 dibujantes** comparten el mismo lienzo y la misma palabra mientras los demás intentan adivinar; ambos artistas reciben puntos al completar la ronda.
   - **Simultáneo**: ambos dibujan al mismo tiempo con colores distintos asignados y forzados por el servidor (cada quien solo puede deshacer sus propios trazos).
   - **Relevos (cada 5s)**: un temporizador alterna el turno entre ambos dibujantes cada 5 segundos con cuenta regresiva en vivo.
3. **📞 Teléfono Descompuesto** *(estilo Gartic Phone / Telestrations)*
   - Cadenas encadenadas de **3 pasos** (2–3 jugadores: *Frase → Dibujo → Adivinanza*) o **5 pasos** (4 jugadores: *Frase → Dibujo → Adivinanza → Dibujo → Adivinanza*).
   - Incluye generador de **palabra aleatoria**, autoguardado de borradores al dibujar y un **Álbum Animado** al final de la partida sincronizado entre jugadores y espectadores/TV.
4. **✏️ Trazo Único (*One-Line Challenge*)**
   - Límite de **1 o 3 trazos continuos** sin levantar el lápiz. Desactiva borrador, relleno, deshacer, rehacer y limpiar; el lienzo se bloquea automáticamente al agotar los trazos.
5. **🖋️ Tinta Limitada**
   - Presupuesto configurable de **1200 px / 2000 px / 3200 px** medido por la distancia real recorrida en el lienzo, con **barra de tinta en tiempo real** y recorte automático si se agota la tinta en medio de un trazo (sin reembolso al deshacer).
6. **🎲 Modo Caos**
   - En cada ronda gira una ruleta animada que aplica un modificador sorpresa sin repetición inmediata:
     - 🪞 **Espejo Horizontal**: los trazos se reflejan de izquierda a derecha.
     - 🙃 **Lienzo al Revés**: quienes adivinan y los espectadores ven el lienzo girado 180°.
     - 🖌️ **Pincel Gigante**: grosor fijo de `32px` y sin herramienta de relleno.
     - 🎨 **Solo 2 Colores**: sortea 2 colores aleatorios de la paleta para toda la ronda.
     - 🚫 **Sin Borrador**: desactiva borrador, deshacer, rehacer y limpiar.
     - 👻 **Tinta Invisible**: cada trazo desaparece para el dibujante al soltar, pero sigue visible para quienes adivinan.
     - ⚡ **Ronda Turbo**: mitad de tiempo por turno y **+50% puntos extra**.

---

### 🖌️ Lienzo y Herramientas de Dibujo
- **7 herramientas**: `Lápiz` (textura granular), `Pluma`, `Plumón` (tinta semitransparente), `Spray`, `Caligráfico` (punta biselada a 45°), `Borrador` y `Relleno` (flood fill).
- **16 colores predefinidos** + selector de color personalizado, 4 grosores rápidos y control deslizante (`2px` – `36px`).
- **Historial y atajos**: Deshacer (`Ctrl+Z`), Rehacer (`Ctrl+Y`) y Limpiar lienzo.
- **Soporte para tablet y stylus**: Modo **Solo lápiz (rechazo de palma)** y detección de presión del lápiz óptico.
- **Sincronización en vivo y resiliencia**: transmisión de trazos en tiempo real por Socket.IO y recuperación automática de estado/trazos tras desconexiones (`room:sync`).

---

### 🎬 Replay en Timelapse y Galería Final
- Reproductor progresivo trazo a trazo (**1x / 2x / 4x**), con pausa, reinicio, barra de progreso interactiva y descarga en **PNG**.
- Disponible como vista previa automática al finalizar cada ronda, en la **Galería Final** de la partida y dentro de cada dibujo del **Álbum Animado** de Teléfono Descompuesto.

---

### 👁️ Modo Espectador y Modo TV / Proyector
- Hasta **12 espectadores** pueden unirse a cualquier sala en **cualquier fase** (incluso si la partida ya comenzó o si los 4 cupos de jugador están llenos).
- Enlace dedicado **Enlace TV / Espectador** (`/?room=CODIGO&tv=1`) con vista ampliada y botón de **Pantalla completa**.
- Ocultación estricta de palabras secretas y opciones de elección para evitar spoilers, con soporte para cambiar entre espectador y jugador en el lobby o al terminar la partida.

---

### 🧑‍🎨 Avatares Personalizables
- Editor de avatar disponible desde la pantalla de inicio y en el lobby con **3 modos**:
  - **Inicial**: inicial del apodo sobre color elegido.
  - **Ícono**: selección entre 20 emojis.
  - **Dibujo libre (128×128)**: mini-lienzo con lápiz, borrador, grosores, paleta de tintas y deshacer.
- Guardado automático en el navegador y sincronización en vivo con toda la sala.

---

### 📚 Banco de Palabras, Categorías y Panel `/admin`
- Más de **2,150 palabras únicas** (**1,189 en español** y **968 en inglés**, de 3 a 12 letras) distribuidas en **25 categorías** (incluyendo *Anime*, *Cine*, *Series*, *Ciberseguridad*, *Videojuegos*, *Ciencia*, *Tecnología*, *Mitología*, *Fantasía*, *Deportes*, *Música*, *Comida*, *Animales*, etc.).
- **Paquetes temáticos y filtro de categorías** en el lobby, con selección sin repetición (*shuffle-bag*) entre rondas, revanchas y salas.
- **Panel administrativo en `/admin`**: protegido por sesión HMAC, con CRUD completo, filtros, búsqueda, estadísticas e importación masiva JSON persistida en disco (`WORDS_DATA_PATH`).

---

### 💬 Social y Audio
- **Reacciones flotantes** en vivo (`👏`, `😂`, `🔥`, `😱`, `❤️`, `🎉`) y **mensajes rápidos predefinidos** en lobby y partida (sin spoilers).
- **Efectos de sonido procedurales** y **música de fondo** adaptativa (con alerta en los últimos 10 segundos) y controles independientes de volumen/silencio.

---

## 🛠️ Stack Tecnológico y Estructura

Monorepo gestionado con **npm workspaces**:

| Paquete | Ruta | Tecnologías |
| :--- | :--- | :--- |
| `@drawsomething/shared` | [`shared/`](shared) | TypeScript, tipos compartidos, banco de palabras y motor determinista de renderizado Canvas 2D |
| `@drawsomething/server` | [`server/`](server) | Node.js, Express, Socket.IO, gestión de salas en memoria, API REST `/api/admin` y pruebas (`tsx --test`) |
| `@drawsomething/client` | [`client/`](client) | React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons, Socket.IO Client |

---

## 🚀 Instalación y Ejecución Local

### Requisitos
- **Node.js 22+** y **npm**

### Pasos
```bash
# 1. Instalar dependencias de todos los workspaces
npm install

# 2. (Opcional) Configurar variables de entorno
cp .env.example .env

# 3. Iniciar en modo desarrollo (shared + server + client con recarga)
npm run dev
```

En desarrollo, el cliente corre con Vite y se conecta al servidor en el puerto `3001` (configurable con `PORT`).

### Scripts disponibles
```bash
npm run dev        # Ejecuta shared (watch), server y client en paralelo
npm run build      # Compila shared, server y client para producción
npm start          # Inicia el servidor compilado (sirve también client/dist)
npm test           # Compila shared y ejecuta la suite de pruebas del servidor
npm run typecheck  # Verificación de tipos TypeScript en shared, server y client
```

---

## 🐳 Despliegue con Docker Compose

El proyecto incluye `Dockerfile`, `Dockerfile.dev`, `docker-compose.yml` y `docker-compose.prod.yml` con persistencia de palabras en volumen Docker y *healthcheck* en `/api/health`.

### Desarrollo con hot reload

`docker-compose.yml` usa `Dockerfile.dev`, monta el código fuente y ejecuta shared/server/client en modo watch. Abre `http://localhost:5173` o `http://localhost:${APP_PORT:-8088}`:

```bash
cp .env.example .env
# Configura GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI y ADMIN_EMAIL en .env
docker compose up --build
```

Los cambios en `client/src`, `server/src` y `shared/src` se recargan automáticamente. Si cambias dependencias (`package.json`), reconstruye con `docker compose up --build`.

### Producción

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

### Variables de Entorno (`.env`)

| Variable | Por defecto | Descripción |
| :--- | :--- | :--- |
| `PORT` | `3001` | Puerto interno de Express / Socket.IO |
| `APP_PORT` | `8088` | Puerto expuesto en el host al usar Docker Compose |
| `ADMIN_EMAIL` | *(vacío)* | Correo de Google autorizado para acceder al panel `/admin` |
| `WORDS_DATA_PATH` | `./data/words.json` | Ruta del archivo JSON donde se persiste el banco de palabras |
| `GOOGLE_CLIENT_ID` | *(vacío)* | Client ID de Google OAuth para inicio de sesión opcional |
| `GOOGLE_CLIENT_SECRET` | *(vacío)* | Client Secret de Google OAuth (solo servidor) |
| `GOOGLE_REDIRECT_URI` | `http://localhost:8088/api/auth/google/callback` | URI de callback autorizada en Google Cloud Console |
| `AUTH_SESSION_SECRET` | *(aleatorio)* | Secreto HMAC para firmar sesiones de usuario |
| `AUTH_DB_PATH` | `./data/drawsomething.db` | Ruta de la base SQLite de usuarios y estadísticas |
| `GA_MEASUREMENT_ID` | *(vacío)* | ID de medición de Google Analytics 4 (ej. `G-XXXXXXXXXX`); vacío desactiva el seguimiento |
