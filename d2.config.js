/** @type {import('@dhis2/cli-app-scripts').D2Config} */
const config = {
    type: 'app',
    name: 'duplicate-event-plugin',
    title: 'Duplicate Event Plugin',
    description: 'Capture form field plugin to duplicate an existing event into a new, unsaved event form',
    entryPoints: {
        app: './src/App.jsx',
        plugin: './src/Plugin.jsx',
    },
}

module.exports = config
