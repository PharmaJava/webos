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

## Fallos ya cometidos (no repetirlos)

Regla: **cada fallo nuevo se apunta aquí** (qué pasó y cómo evitarlo), en el mismo commit que lo arregla, en `main`,
`samsung` y `phone`.

- **Novedades sin actualizar** (1.7.0 a 1.7.2 salieron con las de 1.6.7): ver la regla de arriba; sin Novedades no se compila.
- **Novedades viejas en Samsung**: el tpk lleva `tizentv/whatsnew.json` (se había quedado en Stremio Origin 1.2.0).
  Copiarlo de `assets/whatsnew.json` en cada versión de Samsung.
- **Novedades viejas en el móvil** (1.7.0 a 1.7.4 enseñaban las de 1.6.6): el móvil lee `assets/whatsnew-phone.json`, y solo
  si falta `assets/whatsnew.json`. En la rama `phone`, subir la versión y añadir lo nuevo en `whatsnew-phone.json`.
- **Perfil infantil con títulos de adultos** (1.6.0 a 1.7.3): al unir Stremio Origin 1.2.1 se perdió la llamada a
  `board_profile_changed()` al cambiar de persona, y Películas, Series, Explorar, las plataformas y la búsqueda se
  quedaban con lo del perfil anterior. Tras unir cambios de Stremio Origin (o tocar perfiles), comprobar que al pasar a
  un perfil infantil todo se carga de nuevo (`whos_person_refresh` en `src/screens/whos.c`) y que los filtros
  infantiles (`kids_on()`) siguen en Inicio, Películas, Series, Explorar, plataformas y Buscar.
- **"El mejor para esta TV" elegía un 4K que se cortaba** (hasta 1.7.1): se fiaba de las semillas del indexador (84
  anunciadas, 4 conectadas) sin techo. Ahora `p2p_cap` en `src/core/best.c` (0,5 Mb/s por semilla, 30 como máximo hasta
  medir, y lo aprendido en `p2pMbps`). No volver a quitar ese techo ni lo aprendido.
- **Parones de torrents con sitio libre en la tele** (hasta 1.7.6): el motor solo movía la zona a descargar cuando al
  reproductor le faltaba un trozo, con un tope fijo de 72 MB por delante, así que el colchón se vaciaba entero cada vez.
  Al rehacer `tools/engine/engine.patch` con otra versión del motor, conservar lo marcado «Stremio Claude»: el ancla
  que sigue al lector, `maximum_window_front_bytes` y `sequential_download`; `streaming_window_test` (300 MB) lo vigila.
- **La sugerencia tenía peor imagen que lo elegido** (hasta 1.7.6): mandaba la etiqueta «4K» aunque fuera de 4 GB, y salía
  por delante de «Última usada». Ver `PICTURE_RULES` en `best.c` y `tests/sources/run.sh`.
- **Salvapantallas de LG sobre la película**: hay que renovar `registerScreenSaverRequest` (al empezar, al volver al
  frente y cuando la tele lo da de baja) y dar a la ventana exportada la pantalla entera también con bandas negras
  (`is_fitted_full` en `video_webos.c`, Stremio Origin #92). No tocar sin probar una película 2.39:1 en una LG.
- **Logo de la plataforma tapado por su insignia**: el héroe de una página de plataforma va bajo `BADGE_DY` (`board.c`).
- **Workflow con YAML no válido**: un `name:` con dos puntos sin comillas no se ejecuta nunca. Poner comillas.
- **Workflows temporales que se quedan en la rama**: cada push a la rama de trabajo los vuelve a lanzar y rehace los
  borradores con lo que haya en la rama. Quitarlos en cuanto el borrador está hecho.
- **Lo que publica solo**: un push a `main` publica Android TV y uno a `phone` publica el móvil si cambia la versión. No
  subir versión en esas ramas sin el visto bueno del usuario.
- **Versión de un tpk mal leída**: `\bversion=` coincide con `api-version=`; usar `\sversion=`.
- **Desde esta sesión**: `gh release download/create` (GraphQL) y publicar releases dan 403. Descargar con la API REST
  (`gh api -H "Accept: application/octet-stream" repos/.../releases/assets/<id>`) y dejar que el usuario publique.
- **Actions desactivado en PharmaJava/webos** (20-12-2026): ningún push lanzaba nada y no se avisó hasta tarde. Tras cada
  push, comprobar que arranca (`gh api repos/PharmaJava/webos/actions/runs`); si no, pedir al usuario que mire
  Settings → Actions del repo. Activarlo no relanza los push de antes: hace falta un push nuevo (con un cambio real) o
  *Run workflow* (desde aquí da 403; los temporales llevan `workflow_dispatch` y deben estar también en main).
- **Samsung 2017: se oía pero no se veía** (0.3.0): AVPlay pinta la película detrás de la página y `<html>` tenía fondo opaco. Al
  reproducir nada puede tener fondo, tampoco `<html>`; `tests/run.js` lo comprueba («nothing covers the picture»).
- **Samsung 2017: no se veía dónde estaba el foco** (0.4.0): los colores iban en un `<style>` escrito por `app.js` y la política de
  una app empaquetada de Tizen (`style-src 'self'`) lo descarta. Estilos solo en `app/app.css` o en `elemento.style`; `tests/run.js`
  sirve la app con esa política y comprueba en cada tecla que lo enfocado se distingue.
- **Samsung 2017: punto azul en el centro de la película** (hasta 0.4.0): lo dibuja el `<object>` de AVPlay. Va con `opacity: 0` y
  `clip`. Era visible en las capturas (un icono en el centro) y se dio por cosa de la prueba: todo lo raro de una captura se mira.
- **Samsung 2017: filas de fuentes descolocadas con todas las pruebas en verde** (0.5.0, visto antes de publicar): la clase nueva
  `pin` ya era la de la pantalla del PIN. Antes de estrenar una clase, buscarla en `app/app.css`, y mirar siempre la captura;
  `tests/run.js` comprueba ahora que cada fila está en su sitio.
- **Un torrent que nunca arrancó no quedaba en rojo al darle a Atrás** (1.7.7): en `p2p_player_closed` (`src/core/p2p.c`)
  `learn_rate()` iba después de `remove_all()`, y el motor ya no sabía del torrent, así que no se apuntaba nada. Lo que pregunta al
  motor va siempre antes de soltar el torrent; `tests/p2pclose/run.sh` lo comprueba en las tres ramas.
- **Restos de torrents en el USB tras un apagón** (hasta 1.7.8): al abrir la app sólo se limpiaba la memoria de la tele. `usb_leftovers()`
  (`src/core/p2p.c`) limpia ahora una vez cada USB con el motor parado; borra sólo `<USB>/tv.stremioorigin.app-engine`.
- **Una bandera no es el audio** (hasta 1.7.8): «VOSE» o «sub esp» con 🇪🇸 contaban como audio en español. `langs_heard()` (`best.c`) y
  `heard()` (`samsung2017/app/app.js`) separan los subtítulos. Un título con varios idiomas cuenta para todos, nunca se descarta por eso.
- **El nombre de una fuente puede mentir** (hasta 1.7.9): «4K» o «ENG» salen del nombre. Desde la 1.8.0 se miran por dentro los mejores enlaces
  directos (`srcprobe.c`, `samsung2017/app/probe.js`). Nunca abrir así un enlace debrid sin marca de «listo» (`best_probe_ok`, `canLook`): haría
  que el servicio bajara el archivo a la cuenta. De uno en uno, y Reproducir espera 4 s como mucho. El MKV que no dice idioma es inglés; MP4, no se sabe.
- **Una prueba con 127.x no prueba los enlaces directos**: la app los toma por el motor de torrents. Servir la prueba desde la IP del contenedor.
- **El idioma no manda sobre la calidad** (regla del usuario, 2-1-2027): primero que no se pare, la imagen y las semillas; el idioma (inglés
  y luego español) desempata entre parecidas, y sólo lo que no tiene ninguno de los dos baja al final. Ver `best_sort` y `lang_sc`.
- **Samsung 2017: avanzar dos veces seguidas volvía al principio** (hasta 0.3.0): la respuesta de un salto anterior borraba el nuevo.
  Las respuestas del reproductor, de la cuenta y de los addons se comprueban contra la película, el perfil y la cuenta de ese momento.
- **Cosas de una cuenta en otra** (hasta 1.8.0): al cerrar sesión se quedaban listas y gustos, y entrar con otra cuenta tras caducar la sesión mezclaba las bibliotecas.
  Desde la 1.9.0 todo cambio de cuenta pasa por `src/core/accounts.c` (`acct_signed_in`, `acct_use`, `acct_leave`, `acct_remove`): una clave nueva que sea de la
  cuenta va en `is_acct_key`, y toda respuesta de red que se guarde comprueba `acct_gen()`. Nunca guardar la `authKey` antes de saber de quién es
  (`getUser`). `tests/accounts/run.sh` lo comprueba, también con la luz cortada a mitad.
- **Dos funciones con el mismo nombre en `samsung2017/app/app.js`** (visto antes de publicar la 0.9.0): la segunda anula a la primera sin avisar. `tests/run.js` lo mira ahora.
- **Respuestas sin comprobar**: antes de decir que algo falta o está hecho, mirarlo (se dijo que el PR a Stremio Origin
  no llevaba el arreglo del salvapantallas y sí lo llevaba).
- **«Buscando pares…» para siempre a los pocos minutos** (motor, hasta 1.7.6): en un torrent híbrido (huellas v1 y v2) la
  ventana suelta piezas ya vistas, libtorrent vuelve a recibir sus huellas v2 y, al «no tenerlas», da el torrent por
  contradictorio (`torrent_inconsistent_hashes`): 0 pares y nunca vuelve. Arreglado en dos parches de `engine.patch`
  (`nuvio-dropped-hashes`, `nuvio-hashes-known`). Cualquier prueba de la ventana se hace **también con un torrent
  híbrido** y un par v2 sin cifrar: el torrent de prueba era sólo v1 y no lo vio.
- **La ventana de los torrents se pasaba de su tamaño al saltar lejos** (1-1-2027, también en la 1.7.6): `trim_route` soltaba los
  trozos uno a uno y cada uno esperaba al hilo de libtorrent (`have_piece`), así que lo nuevo llegaba antes de haber hecho sitio
  (hasta 172 MB de 160 con el procesador justo). Ahora pregunta una vez por todos (`status(query_pieces)`) y les quita la prioridad en
  una sola llamada. `nuvio_engine_streaming_window_test` lo comprueba: pásala también con `taskset -c 0,1`, que se parece más a una tele.
- **El motor llevaba la ruta del ordenador** si se compilaba con `ENGINE_DEPS` fuera de `ENGINE_WORK`: `private-check.py` no dejó cerrar
  el paquete de Samsung. `build-engine.sh` cubre ya esa carpeta (`-ffile-prefix-map=$DEPS=`).
- **Un torrent lento no es culpa de la línea**: una fuente nunca vista salía en rojo «Demasiado pesado para tu velocidad
  de internet» con 217 Mbps, porque el aviso usaba lo que dieron los últimos torrents. Para un torrent, ese aviso sólo
  compara con la línea medida; cómo irá lo dice `best_verdict`, con sus palabras. Y los datos de la app en la LG están en
  `/media/developer/apps/usr/palm/data/tv.stremioorigin.app`, no en la carpeta `data/` de la aplicación (es una copia vieja).
- **Una pieza bajada, borrada y vuelta a bajar toda la película**: la pieza por la que se continúa se quedaba con la
  prioridad más baja de libtorrent, no con ninguna. Al soltar una pieza, su prioridad va a cero. Se ve en el registro:
  «refetched» no debe subir mientras nadie rebobina.
- **Minuto perdido al cambiar de fuente**: si la tele rechaza el salto (error 700), la película empieza en 0 y ese 0 se
  guardaba como el sitio. Mientras se deba un sitio (`place.h`) no se escribe el progreso, y la fuente siguiente sigue ahí.
- **Lo aprendido de un torrent se perdía** al cerrar la app o apagar la tele: se apunta también mientras se ve.

## Otras reglas del proyecto

- El usuario quiere que los PR de este repo se fusionen siempre sin preguntar (30-12-2026), una vez pasadas las pruebas. Lo de esperar
  su visto bueno antes de subir versión o publicar sigue igual.
- Samsung de 2017 (Tizen 3.0, sin .NET): app web aparte en `samsung2017/` (Chromium 47: solo ES5). El tpk de la rama `samsung`
  no arranca ahí. Versión propia en `app/app.js` y `app/config.xml`; pasar `tests/run.js` en un Chromium 47 antes de repartirla.
  Los torrents van en `engine/engine.js` (Node 4.4.3 de la TV; se rehace `app/service.js` con `npm run build`) y se prueban con
  `engine/test.js`; Cloudflare WARP, en `engine/warp.js`, con `engine/test-warp.js`; el USB, en `engine/usb.js`, con `engine/test-usb.js`. Sin torrents ni WARP la app no le sirve al usuario: no repartir una versión que no los lleve.
- Antes de compilar o publicar una versión, explica al usuario qué vas a cambiar y espera su visto bueno.
- Versión: `pkg/appinfo.json` (LG y Android TV), `tizentv/tizen-manifest.xml` (Samsung),
  `android-phone/app/build.gradle` (`versionCode` x*10000+y*100+z y `versionName`, móvil).
- LG y Samsung se compilan con un workflow temporal en la rama de trabajo que deja un **borrador** de release;
  el usuario lo publica (LG como Latest, Samsung sin Latest). Después: actualizar la tienda de FreeTV en
  `gh-pages` (el ipk, `apps.json`, `api/apps.json`, `api/apps/tv.stremioorigin.app/manifest.json` y
  `releases/latest.json` con su sha256) y quitar el workflow temporal.
- Nunca imprimir ni sacar secretos (solo dentro de workflows); nunca subir `keys.env`, keystores ni APKs; ver
  `NOTICE-keys.md`.
