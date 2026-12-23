import React from 'react'

const App = () => (
    <div style={{ padding: 24, maxWidth: 720, fontFamily: 'sans-serif' }}>
        <h2>Duplicate Event Plugin</h2>
        <p>
            This is a Capture app <strong>form field plugin</strong>. It has no
            standalone UI.
        </p>
        <ol>
            <li>Open the <em>Tracker Plugin Configurator</em> app.</li>
            <li>Select the <em>form field</em> plugin type and your event program.</li>
            <li>
                Add this plugin to the form and map <strong>every data element</strong> you
                want copied. The alias can be anything (letters only); fields are matched to
                data elements by code or name automatically.
            </li>
            <li>Save the configuration.</li>
        </ol>
        <p>
            In Capture, open <em>New event</em> for the program: a
            &ldquo;Duplicate from existing event&hellip;&rdquo; control appears.
        </p>
    </div>
)

export default App
