import React, { useCallback, useMemo, useState } from 'react'
import { useDataEngine } from '@dhis2/app-runtime'
import { Button, SingleSelect, SingleSelectOption, NoticeBox } from '@dhis2/ui'

/**
 * Duplicate Event plugin (Capture form field plugin, EVENT programs).
 *
 * Shown on the "New event" form. Lists existing events of the same program +
 * org unit, one card per event with ALL its values. "Copy values" pre-fills the
 * (unsaved) form; the event date is set to today and stays editable.
 *
 * Field matching: plugin fields are matched to data elements automatically
 * (code, name, short name, form name, letters-only alias). Anything that could not
 * be matched is shown with a selector so it can be mapped manually (remembered
 * per program in this browser).
 */

const MAX_EVENTS = 1
const SKIPPED_TYPES = ['FILE_RESOURCE', 'IMAGE']

// ---- helpers ---------------------------------------------------------------

const getProgramId = () => {
    const wins = [window]
    try {
        if (window.parent && window.parent !== window) wins.push(window.parent)
    } catch (e) { /* ignore */ }
    for (const w of wins) {
        try {
            const { search, hash } = w.location
            const candidates = [search, hash.includes('?') ? hash.slice(hash.indexOf('?')) : '']
            for (const c of candidates) {
                const id = new URLSearchParams(c).get('programId')
                if (id) return id
            }
        } catch (e) { /* cross-origin */ }
    }
    return null
}

const today = () => new Date().toISOString().slice(0, 10)
const norm = v => (v ?? '').toString().trim().toLowerCase()
const lettersOnly = v => norm(v).replace(/[^a-z]/g, '')

const toFormValue = (type, raw) => {
    switch (type) {
        case 'DATETIME': {
            const [date, time = ''] = String(raw).split('T')
            return { date, time: time.slice(0, 5) }
        }
        case 'AGE':
            return { date: String(raw).slice(0, 10) }
        case 'ORGANISATION_UNIT':
            return { id: String(raw) }
        case 'COORDINATE': {
            const arr = JSON.parse(raw)
            return { latitude: Number(arr[1]), longitude: Number(arr[0]) }
        }
        default:
            return String(raw)
    }
}

/** dataElementUid -> pluginFieldAlias */
const buildAliasMap = (dataElements, fieldsMetadata) => {
    const aliases = Object.entries(fieldsMetadata)
    const map = {}
    const used = new Set()
    const assign = (de, alias) => { map[de.id] = alias; used.add(alias) }

    const passes = [
        [de => [de.code], m => [m.code]],
        [de => [de.name, de.displayName], m => [m.name]],
        [de => [de.shortName, de.displayShortName], m => [m.shortName]],
        [de => [de.formName, de.displayFormName, de.displayName], m => [m.formName, m.name]],
    ]
    for (const [deKeys, metaKeys] of passes) {
        for (const de of dataElements) {
            if (map[de.id]) continue
            const deVals = deKeys(de).map(norm).filter(Boolean)
            if (!deVals.length) continue
            const match = aliases.find(([alias, m]) =>
                !used.has(alias) && metaKeys(m).map(norm).some(v => v && deVals.includes(v)))
            if (match) assign(de, match[0])
        }
    }
    // alias == name with non-letters removed
    for (const de of dataElements) {
        if (map[de.id]) continue
        const keys = [de.code, de.name, de.displayName, de.shortName, de.displayShortName, de.formName, de.displayFormName]
            .map(lettersOnly).filter(Boolean)
        const match = aliases.find(([alias]) => !used.has(alias) && keys.includes(lettersOnly(alias)))
        if (match) assign(de, match[0])
    }
    // alias == UID
    for (const de of dataElements) {
        if (!map[de.id] && fieldsMetadata[de.id] && !used.has(de.id)) assign(de, de.id)
    }
    return map
}

const loadManual = programId => {
    try { return JSON.parse(localStorage.getItem(`dup-event-map:${programId}`) || '{}') } catch (e) { return {} }
}
const saveManual = (programId, map) => {
    try { localStorage.setItem(`dup-event-map:${programId}`, JSON.stringify(map)) } catch (e) { /* ignore */ }
}

// ---- styles ----------------------------------------------------------------

const S = {
    root: { marginTop: 32, marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 16, width: '100%' },
    card: (selected) => ({
        border: `2px solid ${selected ? '#1976d2' : '#d5dde5'}`,
        borderRadius: 6,
        background: '#fff',
        overflow: 'hidden',
    }),
    cardHead: {
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
        padding: '10px 14px', background: '#f1f5f9', borderBottom: '1px solid #d5dde5', flexWrap: 'wrap',
    },
    table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
    th: { textAlign: 'left', padding: '6px 14px', background: '#fafbfc', color: '#555', fontWeight: 600, borderBottom: '1px solid #e5eaef' },
    td: { padding: '6px 14px', borderBottom: '1px solid #eef1f4', verticalAlign: 'top', wordBreak: 'break-word' },
    uid: { fontFamily: 'monospace', fontSize: 12, color: '#6a7a8a' },
}

// ---- component -------------------------------------------------------------

export const Plugin = ({ orgUnitId, fieldsMetadata = {}, viewMode, setFieldValue, setContextFieldValue }) => {
    const engine = useDataEngine()
    const [programId, setProgramId] = useState(null)
    const [events, setEvents] = useState(null)
    const [dataElements, setDataElements] = useState([])
    const [manualMap, setManualMap] = useState({})
    const [loading, setLoading] = useState(false)
    const [message, setMessage] = useState(null)

    const aliasByUid = useMemo(() => {
        const auto = buildAliasMap(dataElements, fieldsMetadata)
        return { ...auto, ...manualMap }
    }, [dataElements, fieldsMetadata, manualMap])

    const deById = useMemo(() => Object.fromEntries(dataElements.map(d => [d.id, d])), [dataElements])
    const deName = id => {
        const d = deById[id]
        return d ? (d.displayFormName || d.displayName || d.name) : id
    }
    const aliasLabel = alias => {
        const m = fieldsMetadata[alias] || {}
        return `${m.formName || m.name || alias} [${alias}]`
    }

    const loadEvents = useCallback(async () => {
        const pid = getProgramId()
        if (!pid) {
            setMessage({ type: 'error', text: 'Could not determine the program from the page URL (programId).' })
            return
        }
        setProgramId(pid)
        setManualMap(loadManual(pid))
        setLoading(true)
        setMessage(null)
        try {
            const res = await engine.query({
                events: {
                    resource: 'tracker/events',
                    params: {
                        program: pid,
                        orgUnit: orgUnitId,
                        ouMode: 'SELECTED',
                        fields: 'event,occurredAt,status,dataValues[dataElement,value]',
                        order: 'occurredAt:desc',
                        pageSize: MAX_EVENTS,
                    },
                },
            })
            const list = res.events.events ?? res.events.instances ?? []
            const uids = [...new Set(list.flatMap(e => (e.dataValues || []).map(dv => dv.dataElement)))]
            if (uids.length) {
                const deRes = await engine.query({
                    dataElements: {
                        resource: 'dataElements',
                        params: {
                            filter: `id:in:[${uids.join(',')}]`,
                            fields: 'id,code,name,shortName,formName,displayName,displayShortName,displayFormName',
                            paging: false,
                        },
                    },
                })
                setDataElements(deRes.dataElements.dataElements || [])
            }
            setEvents(list)
            if (list.length === 0) {
                setMessage({ type: 'info', text: 'No existing events found for this program and organisation unit.' })
            }
        } catch (e) {
            setMessage({ type: 'error', text: `Failed to load events: ${e.message}` })
        } finally {
            setLoading(false)
        }
    }, [engine, orgUnitId])

    const setManual = (uid, alias) => {
        const next = { ...manualMap }
        if (alias) next[uid] = alias
        else delete next[uid]
        setManualMap(next)
        saveManual(programId, next)
    }

    const applyEvent = ev => {
        let copied = 0
        const notMapped = []
        const failed = []

        // eslint-disable-next-line no-console
        console.info('[Duplicate Event] fieldsMetadata:', fieldsMetadata, 'alias map:', aliasByUid)

        for (const { dataElement, value } of ev.dataValues || []) {
            const alias = aliasByUid[dataElement]
            const meta = alias ? fieldsMetadata[alias] : null
            if (!meta) {
                notMapped.push(deName(dataElement))
                continue
            }
            if (SKIPPED_TYPES.includes(meta.type)) continue
            try {
                // eslint-disable-next-line no-console
                console.info('[Duplicate Event] setFieldValue', alias, value)
                setFieldValue({
                    fieldId: alias,
                    value: toFormValue(meta.type, value),
                    options: { touched: true, valid: true },
                })
                copied++
            } catch (e) {
                failed.push(`${deName(dataElement)} (${e.message})`)
            }
        }

        try {
            setContextFieldValue({ fieldId: 'occurredAt', value: today() })
        } catch (e) {
            failed.push(`event date (${e.message})`)
        }

        const parts = [`${copied} value(s) copied from event ${ev.event}. Review the event date and any changed fields before saving.`]
        if (notMapped.length) parts.push(`Not mapped (skipped): ${notMapped.join(', ')}. Use the selectors in the list below to map them.`)
        if (failed.length) parts.push(`Failed: ${failed.join('; ')}.`)
        setMessage({ type: copied === 0 ? 'error' : notMapped.length || failed.length ? 'info' : 'success', text: parts.join(' ') })
    }

    if (viewMode) return null

    const usedAliases = new Set(Object.values(aliasByUid))
    const freeAliases = Object.keys(fieldsMetadata).filter(a => !usedAliases.has(a))

    return (
        <div style={S.root}>
            {!events && (
                <div>
                    <Button small secondary onClick={loadEvents} loading={loading}>
                        Duplicate from existing event…
                    </Button>
                </div>
            )}

            {message && (
                <NoticeBox
                    title={message.type === 'error' ? 'Problem' : undefined}
                    error={message.type === 'error'}
                    warning={message.type === 'info'}
                    valid={message.type === 'success'}
                >
                    {message.text}
                </NoticeBox>
            )}

            {events && events.length > 0 && (
                <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{events.length} existing event(s), newest first. Choose one to copy:</strong>
                        <Button small secondary onClick={() => { setEvents(null); setMessage(null) }}>
                            Close
                        </Button>
                    </div>

                    {events.map(ev => (
                        <div key={ev.event} style={S.card(false)}>
                            <div style={S.cardHead}>
                                <div>
                                    <strong>{(ev.occurredAt || '').slice(0, 10) || 'No date'}</strong>
                                    <span style={{ marginLeft: 12, color: '#555' }}>{ev.status}</span>
                                    <div style={S.uid}>Event UID: {ev.event}</div>
                                </div>
                                <Button small primary onClick={() => applyEvent(ev)}>
                                    Copy values
                                </Button>
                            </div>
                            <table style={S.table}>
                                <thead>
                                    <tr>
                                        <th style={{ ...S.th, width: '32%' }}>Data element</th>
                                        <th style={{ ...S.th, width: '28%' }}>Value</th>
                                        <th style={{ ...S.th, width: '20%' }}>Event UID</th>
                                        <th style={{ ...S.th, width: '20%' }}>Plugin field</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(ev.dataValues || []).map(dv => {
                                        const alias = aliasByUid[dv.dataElement]
                                        return (
                                            <tr key={dv.dataElement}>
                                                <td style={S.td}>
                                                    {deName(dv.dataElement)}
                                                    <div style={S.uid}>{dv.dataElement}</div>
                                                </td>
                                                <td style={S.td}>{dv.value}</td>
                                                <td style={{ ...S.td, ...S.uid }}>{ev.event}</td>
                                                <td style={S.td}>
                                                    {alias ? (
                                                        <span style={{ color: '#2e7d32' }}>✓ {alias}</span>
                                                    ) : (
                                                        <SingleSelect
                                                            dense
                                                            placeholder="Not mapped – choose"
                                                            selected={''}
                                                            clearable
                                                            onChange={({ selected }) => setManual(dv.dataElement, selected)}
                                                        >
                                                            {freeAliases.map(a => (
                                                                <SingleSelectOption key={a} value={a} label={aliasLabel(a)} />
                                                            ))}
                                                        </SingleSelect>
                                                    )}
                                                    {alias && manualMap[dv.dataElement] && (
                                                        <div>
                                                            <a href="#" onClick={e => { e.preventDefault(); setManual(dv.dataElement, null) }}>
                                                                reset
                                                            </a>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ))}
                </>
            )}
        </div>
    )
}

export default Plugin
