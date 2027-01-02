/* Stremio Claude: several Stremio accounts remembered on one device, each entered with a PIN of its own (no email and
   password again). One is in use at a time and everything of it (its key, addons, profiles, library, lists, preferences,
   Trakt and MDBList) is its own: nothing of one is ever shown, kept or sent as another's.
   How it is kept: the account in use lives in state.json, as it always did; the others wait each in a file of their own
   (account-<id>.json). A switch writes the one leaving to its file first and then state.json once, whole, with the one
   coming: whatever instant the power goes, state.json says one account and has that account's data.
   The PIN keeps a family's accounts apart; it is not proof against someone who takes the files out of the device.
   Logs never carry an address, a name or a PIN. */
#ifndef SB_ACCOUNTS_H
#define SB_ACCOUNTS_H
#include "cJSON.h"
#define ACCT_MAX 5
typedef struct { char id[64], mail[128], name[64], pin[80], tag[72]; unsigned seed; int pal; } Acct;

int  acct_count(void);                 /* remembered here (0: none was ever asked to be: one account, as always) */
const Acct *acct_at(int i);
const Acct *acct_get(const char *id);
const char *acct_active(void);         /* the id of the one in use, "" signed out */
void acct_remember(void);              /* the one in use put on the list (its name and face as they are now) */
int  acct_set_pin(const char *id, const char *pin4);
int  acct_check_pin(const char *id, const char *pin4);
int  acct_needs_pin(void);             /* several accounts and the one in use has no PIN yet */
int  acct_ready(const char *id);       /* 1: its session is kept here; 0: it has to sign in again */

/* the one in use put away (its session kept) and nobody signed in: to sign another in. 0: it could not be written
   (no room) and nothing changed */
int  acct_leave(void);
/* to a remembered one. 1 done; 0 could not be written, nothing changed; -1 its session is not here: sign in */
int  acct_use(const char *id);
/* a sign-in just answered (email, the phone's code, a phone): whoever was here is put away, this one's own things
   come back if it is remembered. 0: could not be written */
int  acct_signed_in(const cJSON *user, const char *authKey);
void acct_forgot(const char *id);      /* the PIN forgotten: signing in again as this account clears it */
void acct_remove(const char *id);      /* off this device, with everything of it kept here; its session ended */

unsigned acct_gen(void);               /* changes with the account: an answer asked for before is another's */
void acct_on_change(void (*f)(void));  /* run after every change of account, with the new one in place */
void acct_on_leave(void (*f)(void));   /* run just before the account changes, the old one still in place */
#endif
