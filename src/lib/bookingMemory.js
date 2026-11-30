// What this running app remembers about recent bookings. Lost on a restart.
// On globalThis because Next can load a module more than once (see lib/db.js).
export const memory = (globalThis[Symbol.for('carrecoverynw.bookings')] ??= {
    running: new Map(),   // booking ID -> { hash, promise }: being taken now
    // booking ID -> { hash, working, emailing, saved, at }: the only details it
    // may be used for, oldest first. `emailing` counts emails sent in place of
    // saving, `working` any other work, and neither counts alert emails.
    known: new Map(),
    emails: new Map(),    // booking ID -> { hash, sending, active }: booking email sending (active) or sent
    delivering: new Map(),   // booking ID -> { hash, work }: its alert is being sent or retried
    // Last use of the newest booking dropped from `known`. A restart drops them
    // all, so it starts as the time the app started.
    forgotten: Date.now(),
    alerted: new Map(),   // draft alert claim -> its latest result, noted before it is saved
    finished: new Map(),  // booking ID -> time: booking taken or ID replaced, so its draft is over
    replacing: new Set(),    // lists of old form IDs, while a newer ID's booking or draft is being saved
    closing: new Map(),   // booking ID -> { tries, at }: finished, but its draft isn't closed yet
    sweep: { timer: null, at: 0 },   // the next check for unfinished bookings
});
