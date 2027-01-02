# Stremio Claude para Samsung de 2017 (Tizen 3.0)

Las Samsung de 2017 (series MU, Q7F, Q8F, Q9F...) no tienen .NET, así que la app nativa de la rama `samsung` no arranca en
ellas. Esta es otra app, web, con el aspecto de la de LG, escrita para su navegador (Chromium 47: solo ES5, sin variables CSS ni grid) y
su reproductor (AVPlay). Probada en una UE55MU6405 con la 0.3.0: instala, entra y
reproduce, pero sin imagen. Con la 0.4.0: se ve, pero no se veía dónde está el foco y salía un punto azul en el centro (arreglado
en la 0.4.1, falta verlo en la TV).

- Tiene: entrar con un código, Inicio, Descubrir, Películas, Series, Anime, biblioteca, plataformas (Netflix, Prime Video...), Buscar, seguir viendo, biblioteca, fuentes ordenadas para esta TV,
  audio y subtítulos, siguiente episodio y una pantalla de comprobación.
- Torrents: los abre la propia TV. `app/service.js` es un servicio que corre en su Node.js 4.4.3 (lo hace también TizenBrew en
  Tizen 3.0), busca en trackers y DHT, guarda en memoria solo unos 100 MB alrededor de lo que se ve y lo sirve al reproductor
  en 127.0.0.1:11499. Opcional: la dirección de un ordenador con Stremio abierto, si la TV va justa.
- Fuentes (0.5.0), con las reglas de la app de la LG: cada torrent dice si aguantará (verde, ámbar, rojo) y cuántos MB/s necesita,
  según su tamaño, sus semillas y lo que dio de verdad en esta TV (se recuerda dos semanas). Arriba, la última usada, la mejor
  para la TV, la que menos se parará y la de mejor calidad. «Continuar» sigue solo con la última fuente usada.
- Idiomas de las fuentes (0.7.0): fila con los idiomas, orden por estabilidad, imagen, semillas e idioma (*Ajustes > Reproducción > Idioma de las fuentes*; inglés y luego español),
  los subtítulos no cuentan como audio, y el audio real de lo ya abierto se recuerda.
- Varias cuentas de Stremio (0.9.0): cada una inicia sesión una vez, elige un PIN de 4 cifras y después se entra solo con él (*¿Quién está viendo? > Cambiar de cuenta* o *Ajustes > Cuenta y perfiles*). Cinco como mucho; nunca se guarda la contraseña, solo la sesión de Stremio. Se prueba con `PART=5`.
- Comprobar las mejores fuentes (0.8.0): `app/probe.js` lee el principio de los mejores enlaces directos (Matroska y MP4, trozos de 64 KB) y
  saca su idioma y su imagen de verdad antes de ofrecerlos. De uno en uno, cuatro por título; nunca un enlace que haría al servicio
  debrid bajar el archivo, ni torrents. Se apaga en *Ajustes > Reproducción*. Se prueba con `node tests/probe.js` (ffmpeg) y `PART=4`.
- USB para los torrents (0.6.0): *Ajustes > Torrents > Guardar los torrents en un USB* (apagado de serie). La página pregunta a la TV
  qué unidades hay (`tizen.filesystem`) y `engine/usb.js` solo usa una unidad montada aparte de la memoria de la TV, tras escribir y
  leer en ella: hasta el 70 % de lo libre, 8 GB como mucho, en `stremio-claude-torrents/`. Se borra al cerrar la película y, si la TV
  se apagó a medias, al abrir la app. Si el USB se llena, se saca o la TV no deja escribir, sigue con la memoria.
  Se prueba con `engine/test-usb.js`. Falta verlo en la TV: no está documentado que su Node.js pueda escribir en el USB.
- Los avisos llevan color y forma (✓ ! ✕), para leerlos desde el sofá. La 0.5.0 está probada con Chrome en un ordenador, no en la TV.
- Si la película se corta a medias o el torrent se queda sin nadie, se vuelve a abrir en el mismo minuto (tres veces en diez
  minutos como mucho). Si la TV no deja saltar al minuto guardado, ese minuto no se pierde.
- Cloudflare WARP (`engine/warp.js`): un cliente WireGuard y un TCP mínimos en JavaScript, porque en esta TV no se puede cargar
  `libsbwarp.so`. Como en las otras apps: va directo y, si una dirección no responde, pasa por WARP tres horas (Ajustes: solo si
  algo no responde / siempre / apagado). Vale para addons, carteles y enlaces directos; los torrents no van por él.
- Perfiles: hasta cinco, con personaje, color, PIN y perfil infantil. El primero usa la biblioteca de la cuenta; los demás guardan
  lo suyo en la TV. No son los de la LG: esos van en la cuenta cifrados con una clave que no está en este repositorio (`NOTICE-keys.md`).
- Perfil infantil: solo títulos familiares para todas las edades (7 como mucho) según JustWatch, dibujos de Cinemeta si JustWatch no
  responde, y los infantiles conocidos de `src/core/kids.c`. No se piden los catálogos de los addons ni se busca en ellos.
- `app/data.js` y las letras salen de la app nativa: `python3 samsung2017/tools/gen.py`.

El motor se cambia en `engine/engine.js` y se rehace con `cd engine && npm ci && npm run build` (escribe `app/service.js`);
su prueba, con un enjambre local: `node engine/test.js <node 4.4.3>`. La de WARP, contra un WireGuard real y una línea con pérdidas:
`cd engine/testpeer && go build -o /tmp/testpeer . && cd .. && unshare -n node test-warp.js <node 4.4.3> /tmp/testpeer 0.01`.

Empaquetar: `samsung2017/build.sh`. Instalar: Apps2Samsung, eligiendo el `.wgt`, encima de la anterior. El fichero se llama siempre
igual, así el enlace da la última: https://github.com/PharmaJava/webos/raw/main/samsung2017/stremio-claude-samsung-2017.wgt
Las cuatro partes de las pruebas a la vez, con un Chrome actual y sin pantalla: `PART=1|2|3|4 SB_ARGS="--headless=new" node tests/run.js <chrome> <carpeta>`
(no sustituye a Chromium 47, que es lo que lleva la TV).
Probar: `xvfb-run -s "-screen 0 1920x1200x24" node samsung2017/tests/run.js <chromium 47> <carpeta de capturas>`.
