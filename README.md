# Duplicate Event Plugin (DHIS2 Capture form field plugin, event programs)

Adds a "Duplicate from existing event…" control to the Capture *New event* form.
Pick an existing event (same program + org unit) and its values are copied into the
unsaved form. The event date is set to today and remains editable.

## Install
App Management app -> Upload app -> `duplicate-event-plugin-1.0.0.zip`

## Configure
1. Open **Tracker Plugin Configurator** -> Form field plugins -> select the event program.
2. Add *Duplicate Event Plugin* to the form.
3. Map every data element to copy as a plugin field, using any letters-only alias (matched automatically by data element code/name).
4. Save. Re-save after any program metadata change.

## Develop
npm install && npx d2-app-scripts build   # zip in build/bundle
Requires DHIS2 >= 40.5.
