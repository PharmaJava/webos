# Stremio Claude para Samsung de 2017 (Tizen 3.0)

Las Samsung de 2017 (series MU, Q7F, Q8F, Q9F...) no tienen .NET, así que la app nativa de la rama `samsung` no arranca en
ellas. Esta es otra app, web y más sencilla, escrita para su navegador (Chromium 47: solo ES5, sin variables CSS ni grid) y
su reproductor (AVPlay). **Versión de prueba: no se ha probado todavía en una TV real.**

- Tiene: entrar con un código, Inicio, Películas, Series, Buscar, seguir viendo, biblioteca, fuentes ordenadas para esta TV,
  audio y subtítulos, siguiente episodio y una pantalla de comprobación.
- Torrents: los abre la propia TV. `app/service.js` es un servicio que corre en su Node.js 4.4.3 (lo hace también TizenBrew en
  Tizen 3.0), busca en trackers y DHT, guarda en memoria solo unos 100 MB alrededor de lo que se ve y lo sirve al reproductor
  en 127.0.0.1:11499. Opcional: la dirección de un ordenador con Stremio abierto, si la TV va justa.
- Cloudflare WARP (`engine/warp.js`): un cliente WireGuard y un TCP mínimos en JavaScript, porque en esta TV no se puede cargar
  `libsbwarp.so`. Como en las otras apps: va directo y, si una dirección no responde, pasa por WARP tres horas (Ajustes: solo si
  algo no responde / siempre / apagado). Vale para addons, carteles y enlaces directos; los torrents no van por él.
- No tiene: perfiles ni filtro infantil. Lo que se ve se guarda en la biblioteca principal de la cuenta.

El motor se cambia en `engine/engine.js` y se rehace con `cd engine && npm ci && npm run build` (escribe `app/service.js`);
su prueba, con un enjambre local: `node engine/test.js <node 4.4.3>`. La de WARP, contra un WireGuard real y una línea con pérdidas:
`cd engine/testpeer && go build -o /tmp/testpeer . && cd .. && unshare -n node test-warp.js <node 4.4.3> /tmp/testpeer 0.01`.

Empaquetar: `samsung2017/build.sh`. Instalar: Apps2Samsung, eligiendo el `.wgt`.
Probar: `xvfb-run -s "-screen 0 1920x1080x24" node samsung2017/tests/run.js <chromium 47> <carpeta de capturas>`.
