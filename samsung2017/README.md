# Stremio Claude para Samsung de 2017 (Tizen 3.0)

Las Samsung de 2017 (series MU, Q7F, Q8F, Q9F...) no tienen .NET, así que la app nativa de la rama `samsung` no arranca en
ellas. Esta es otra app, web y más sencilla, escrita para su navegador (Chromium 47: solo ES5, sin variables CSS ni grid) y
su reproductor (AVPlay). **Versión de prueba: no se ha probado todavía en una TV real.**

- Tiene: entrar con un código, Inicio, Películas, Series, Buscar, seguir viendo, biblioteca, fuentes ordenadas para esta TV,
  audio y subtítulos, siguiente episodio y una pantalla de comprobación.
- No tiene: torrents por sí sola (solo con un ordenador de casa con Stremio abierto, en Ajustes), proxy tipo Cloudflare,
  perfiles ni filtro infantil. Lo que se ve se guarda en la biblioteca principal de la cuenta.

Empaquetar: `samsung2017/build.sh`. Instalar: Apps2Samsung, eligiendo el `.wgt`.
Probar: `xvfb-run -s "-screen 0 1920x1080x24" node samsung2017/tests/run.js <chromium 47> <carpeta de capturas>`.
