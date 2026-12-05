/* (Stremio Claude) Settings > Proxy: a proxy of the person's own, for addons the internet provider blocks.
   Kept for the whole account on this TV (store_root); the address comes from the phone page (core/httpd.c "/proxy") */
#pragma once
void        netproxy_load(void);            /* at start, after net_init: what was kept, and the phone page's handler */
int         netproxy_take(void);            /* main thread: an address sent from the phone kept (1 when one came) */
const char *netproxy_addr(void);            /* "" when none */
const char *netproxy_mode(void);            /* "auto" (only when blocked), "always" or "off" */
void        netproxy_set_mode(const char *mode);
void        netproxy_clear(void);
unsigned    netproxy_generation(void);      /* changes when an address is kept */
