/* Stremio Claude: the parent PIN (four digits, on this TV): checked, or made (typed twice) */
#ifndef SB_PINPAD_H
#define SB_PINPAD_H
#include "core/app.h"
enum { PIN_CHECK, PIN_NEW };
typedef void (*PinDone)(int ok, void *ud);
extern Screen pinPad;
int  pin_is_set(void);
void pin_ask(int mode, const char *title, PinDone done, void *ud);  /* PIN_CHECK with no PIN made: done(1) at once */
/* (an account's PIN, screens/accountsui.c) the same pad for a PIN kept elsewhere: check (NULL: a new one is made, typed
   twice, and handed to save); five wrong close it for 30 s, as a profile's lock. must: it cannot be left without one.
   forgot: a button under the pad says so and runs it (NULL: none) */
typedef struct { const char *title, *ask, *forgotLabel; int (*check)(const char *pin4, void *ud); void (*save)(const char *pin4, void *ud); void (*forgot)(void *ud); PinDone done; void *ud; int must; } PinOwn;
void pin_ask_own(const PinOwn *o);
int  pin_open(void);
#endif
