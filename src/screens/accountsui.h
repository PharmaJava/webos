/* Stremio Claude: the accounts remembered on this device (core/accounts.h): a page to change between them with a PIN,
   to sign another in, and to take one off. Opened from Who's watching, Settings and the sign-in page. */
#ifndef SB_ACCOUNTSUI_H
#define SB_ACCOUNTSUI_H
void accts_open(void);
int  accts_is_open(void);
void accts_tick(void);        /* each frame, before Who's watching's: the page at a start with nobody signed in, the PIN an account still lacks */
#endif
