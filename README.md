# Tomo

Lector de libros *mobile-first*, minimalista y *offline-first* construido con **Tauri v2 (Android)**, **Rust**, **React 19**, **TypeScript**, **Tailwind CSS v4** y **SQLite (FTS5)**.

## Estructura

- `src/` — Frontend React 19 + TypeScript + Tailwind CSS v4 (Biblioteca, Explorar, Lector paginado por columnas CSS con zonas táctiles 25/50/25, *Bottom Sheets*, temas Papel / Sepia / OLED).
- `src-tauri/tomo-core/` — Core Rust **100% desacoplado de Tauri** (SQLite FTS5, parsers `epub`/`txt`/`md`/`docx`/`pdf`, heurística de reflow PDF, clientes Gutendex/OPDS y downloader por streaming). Testeable con `cargo test -p tomo-core` sin compilar el APK ni requerir WebKit2GTK.
- `src-tauri/src/` — Comandos IPC delgados que conectan `tomo-core` con Tauri v2.
- `src-tauri/gen/android/` — Proyecto Android generado con `enableEdgeToEdge()`, intercepción del botón Atrás e `intent-filter` para "Abrir con Tomo" (`.epub`, `.pdf`, `.docx`, `.txt`, `.md`).

## Desarrollo y pruebas

```bash
# 1. Instalar dependencias frontend
npm install

# 2. Probar core Rust (SQLite FTS5, parsers, reflow PDF, Gutendex/OPDS, streaming)
cargo test --manifest-path src-tauri/Cargo.toml -p tomo-core

# 3. Verificar tipos y compilar frontend
npm run build

# 4. Ejecutar en dispositivo Android real
ANDROID_HOME="$HOME/Android/Sdk" NDK_HOME="$HOME/Android/Sdk/ndk/28.2.13676358" npx tauri android dev
```

## Actualizaciones

A partir de **0.6.0**, Tomo busca `latest.json` en la última GitHub Release, descarga el APK en segundo plano y pide instalarlo. La biblioteca, el progreso y los ajustes se conservan porque Android actualiza encima de `com.tomo.reader`.

Las versiones **0.5.0 y anteriores no incluyen el actualizador**. Hay que instalar el APK de 0.6.0 a mano una última vez. Después, cada Release nueva llega sola.

Requisitos de publicación:

1. El repositorio y sus Releases deben ser públicos.
2. El CI exige el keystore de release (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`). Sin esos secretos el workflow falla; no se firma en debug.
3. El `versionCode` sale de la versión (`0.6.0` → `6000`) y tiene que ser mayor que el de la Release anterior.
4. Cada Release publica el APK y `latest.json` con la URL y el SHA-256 del APK.

Para crear el keystore la primera vez (guárdalo fuera del repo):

```bash
keytool -genkeypair -v -keystore tomo-release.keystore -alias tomo -keyalg RSA -keysize 2048 -validity 10000
```

Android **siempre** muestra su diálogo de instalación. Tomo no puede instalar en silencio.

## Historial por fases

1. **Fase 1:** Entorno Tauri v2 + Android, `tomo-core` SQLite FTS5, temas y navegación Atrás.
2. **Fase 2:** Biblioteca, lector táctil paginado y parsers EPUB / TXT / MD.
3. **Fase 3:** Marcadores, subrayados por offset UTF-16 y búsqueda FTS5 (en libro y global).
4. **Fase 4:** Parser DOCX, pipeline de reflow PDF heurístico y visor "Ver página original".
5. **Fase 5:** Gutendex, OPDS 1.2/2.0, descargas por streaming e `intent-filter` Android.
6. **Fase 6:** Actualización automática desde GitHub Releases, con verificación SHA-256 y conservación de datos.
