# Stremio Claude: notas para Claude

App nativa en C (SDL2, GL/GLES2). Ramas y builds:
- `main`: LG webOS (ipk, tag `v<ver>`) y Android TV (tag `android-tv-v<ver>`, se publica solo al subir a main).
- `samsung`: Samsung Tizen (tpk, tag `samsung-v<ver>`).
- `phone`: móviles y tabletas Android (tag `phone-v<ver>`).

## Regla obligatoria: cada cambio sale en Novedades

Todo cambio que llegue a los usuarios (función nueva, arreglo, cambio de comportamiento) se apunta en
**Novedades** dentro de la app (*Ajustes > Acerca de > Novedades*, y la página que sale al abrir una versión
nueva), en el mismo commit que sube la versión. Sin eso no se compila ni se publica.

- `assets/whatsnew.json`: pon `"version"` a la versión nueva y añade cada novedad **arriba** de `items`
  (`{"icon": "wn_new", "title": "...", "text": "..."}`), en inglés, título corto y una o dos frases que un usuario
  entienda (qué cambia para él, no cómo está hecho). Solo se muestran las 8 primeras: las más nuevas primero.
- Traducciones: `assets/i18n/<idioma>.v<ver sin puntos>.json` (p. ej. `es.v172.json`) con cada título y texto
  en inglés como clave. Como mínimo `es`, `fr`, `it` y `pt`.
- Las mismas novedades en las ramas `samsung` y `phone` cuando el cambio llega a ellas (`phone` tiene su propia
  lista: solo lo que aplica al móvil).
- Samsung: su paquete lleva `tizentv/whatsnew.json`, no `assets/whatsnew.json` (tools/build-tpk.sh). Cópialo de
  `assets/whatsnew.json` en la rama `samsung` cada vez, o la tele enseña unas Novedades viejas.
- Además: una línea en `README.md` (lista de novedades, con la versión) y las notas de la release.

## Otras reglas del proyecto

- Antes de compilar o publicar una versión, explica al usuario qué vas a cambiar y espera su visto bueno.
- Versión: `pkg/appinfo.json` (LG y Android TV), `tizentv/tizen-manifest.xml` (Samsung),
  `android-phone/app/build.gradle` (`versionCode` x*10000+y*100+z y `versionName`, móvil).
- LG y Samsung se compilan con un workflow temporal en la rama de trabajo que deja un **borrador** de release;
  el usuario lo publica (LG como Latest, Samsung sin Latest). Después: actualizar la tienda de FreeTV en
  `gh-pages` (el ipk, `apps.json`, `api/apps.json`, `api/apps/tv.stremioorigin.app/manifest.json` y
  `releases/latest.json` con su sha256) y quitar el workflow temporal.
- Nunca imprimir ni sacar secretos (solo dentro de workflows); nunca subir `keys.env`, keystores ni APKs; ver
  `NOTICE-keys.md`.
