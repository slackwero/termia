import { useEffect, useState } from 'react'
import {
  DEFAULT_SETTINGS,
  NUMBER_RANGES,
  isValidSetting,
  type LimitsDisplay,
  type Settings,
  type SettingsPatch
} from '../../../../shared/settings'
import { appStore, useAppState } from '../../state/store'

const set = (p: SettingsPatch): void => {
  void appStore.updateSettings(p)
}

function Switch(p: { checked: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }): React.JSX.Element {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-checked={p.checked}
      aria-label={p.label}
      disabled={p.disabled}
      onClick={() => p.onChange(!p.checked)}
    >
      <span className="switch__thumb" aria-hidden="true" />
    </button>
  )
}

const LIMITS_OPTIONS: { value: LimitsDisplay; label: string }[] = [
  { value: 'barra-y-numero', label: 'Barra y número' },
  { value: 'solo-numero', label: 'Solo número' },
  { value: 'ocultos', label: 'Ocultos' }
]

function Segmented(p: { value: LimitsDisplay; label: string; onChange: (v: LimitsDisplay) => void }): React.JSX.Element {
  return (
    <div className="segmented" role="group" aria-label={p.label}>
      {LIMITS_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          className="segmented__option"
          aria-pressed={p.value === o.value}
          onClick={() => p.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

type NumberKey = keyof typeof NUMBER_RANGES

// Los números se muestran a la manera chilena: 1,25 y 10.000.
function formatNumber(key: NumberKey, v: number): string {
  if (key === 'lineHeight') return String(Math.round(v * 100) / 100).replace('.', ',')
  return key === 'scrollback' ? v.toLocaleString('es-CL') : String(v)
}

function parseNumber(key: NumberKey, text: string): number {
  const t = text.trim()
  // En el interlineado, la coma y el punto son decimales; en los enteros, el
  // punto separa los miles.
  const normalized = key === 'lineHeight' ? t.replace(',', '.') : t.replace(/[.\s]/g, '')
  return normalized === '' ? NaN : Number(normalized)
}

function NumberField(p: { k: NumberKey; value: number; label: string }): React.JSX.Element {
  const [text, setText] = useState(formatNumber(p.k, p.value))
  useEffect(() => setText(formatNumber(p.k, p.value)), [p.k, p.value])
  const range = NUMBER_RANGES[p.k]
  const commit = (raw: number) => {
    // Sin errores de coma flotante (1,1 + 0,05): se redondea a centésimas.
    const v = Math.round(raw * 100) / 100
    if (isValidSetting(p.k, v)) {
      if (v !== p.value) set({ [p.k]: v } as SettingsPatch)
    } else {
      setText(formatNumber(p.k, p.value))
    }
  }
  const step = (dir: 1 | -1) => {
    const v = Math.min(range.max, Math.max(range.min, p.value + dir * range.step))
    commit(v)
  }
  return (
    <div className="number-field">
      <input
        type="text"
        inputMode="decimal"
        aria-label={p.label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit(parseNumber(p.k, text))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(parseNumber(p.k, text))
          else if (e.key === 'ArrowUp') {
            e.preventDefault()
            step(1)
          } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            step(-1)
          }
        }}
      />
      <div className="number-field__steps">
        <button type="button" aria-label={`Subir ${p.label.toLowerCase()}`} onClick={() => step(1)} disabled={p.value >= range.max}>
          ▴
        </button>
        <button type="button" aria-label={`Bajar ${p.label.toLowerCase()}`} onClick={() => step(-1)} disabled={p.value <= range.min}>
          ▾
        </button>
      </div>
    </div>
  )
}

function Row(p: {
  k: string
  label: string
  hint?: string
  isDefault: boolean
  onReset: () => void
  indent?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={p.indent ? 'setting setting--indent' : 'setting'} data-testid="setting" data-key={p.k}>
      <div className="setting__text">
        <span className="setting__label">{p.label}</span>
        {p.hint && <span className="setting__hint">{p.hint}</span>}
      </div>
      {!p.isDefault && (
        <button type="button" className="setting__reset" data-testid="setting-reset" onClick={p.onReset}>
          Restablecer
        </button>
      )}
      <div className="setting__control" data-testid="setting-control">
        {p.children}
      </div>
    </div>
  )
}

// Una fila de un ajuste de sí o no.
function SwitchRow(p: { s: Settings; k: keyof Settings; label: string; hint?: string; disabled?: boolean; indent?: boolean }): React.JSX.Element {
  const value = p.s[p.k] as boolean
  return (
    <Row
      k={p.k}
      label={p.label}
      hint={p.hint}
      indent={p.indent}
      isDefault={value === DEFAULT_SETTINGS[p.k]}
      onReset={() => set({ [p.k]: DEFAULT_SETTINGS[p.k] } as SettingsPatch)}
    >
      <Switch checked={value} label={p.label} disabled={p.disabled} onChange={(on) => set({ [p.k]: on } as SettingsPatch)} />
    </Row>
  )
}

function NumberRow(p: { s: Settings; k: NumberKey; label: string; hint?: string }): React.JSX.Element {
  return (
    <Row
      k={p.k}
      label={p.label}
      hint={p.hint}
      isDefault={p.s[p.k] === DEFAULT_SETTINGS[p.k]}
      onReset={() => set({ [p.k]: DEFAULT_SETTINGS[p.k] } as SettingsPatch)}
    >
      <NumberField k={p.k} value={p.s[p.k]} label={p.label} />
    </Row>
  )
}

function Section(p: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="settings__section">
      <h2 className="settings__section-title">{p.title}</h2>
      {p.children}
    </section>
  )
}

// La pestaña Configuración: cada ajuste se aplica al instante y se guarda en
// ajustes.json. «Restablecer» aparece si un ajuste no tiene su valor por omisión.
export function SettingsView(): React.JSX.Element {
  const snapshot = useAppState((s) => s.settings)
  const s = snapshot.settings
  return (
    <div className="settings" data-testid="settings">
      <div className="settings__body">
        <h1 className="settings__title">Configuración</h1>
        <Section title="Barra superior">
          <Row
            k="limitsDisplay"
            label="Límites de Claude"
            hint="Cómo se ven en la barra superior. El ícono de la barra de menú los sigue mostrando."
            isDefault={s.limitsDisplay === DEFAULT_SETTINGS.limitsDisplay}
            onReset={() => set({ limitsDisplay: DEFAULT_SETTINGS.limitsDisplay })}
          >
            <Segmented value={s.limitsDisplay} label="Límites de Claude" onChange={(v) => set({ limitsDisplay: v })} />
          </Row>
          <SwitchRow s={s} k="music" label="Música" hint="Lo que suena en Spotify o YouTube Music, con sus controles. Apagada, TermIA no consulta ninguna de las dos." />
          <SwitchRow s={s} k="musicSpotify" label="Spotify" hint="Apagado, TermIA no le pregunta nada a Spotify." disabled={!s.music} indent />
          <SwitchRow s={s} k="musicYoutube" label="YouTube Music" hint="Apagado, TermIA no lee el «Ahora suena» de macOS." disabled={!s.music} indent />
        </Section>
        <Section title="Al cerrar y abrir">
          <SwitchRow
            s={s}
            k="closeOnLastTab"
            label="Cerrar la última consola cierra TermIA"
            hint="Si no, al quedar sin pestañas se abre una consola nueva en tu carpeta personal."
          />
          <Row
            k="openAtLogin"
            label="Abrir TermIA al iniciar sesión en la Mac"
            hint="También se cambia en Ajustes del Sistema › General › Ítems de inicio."
            isDefault={!snapshot.openAtLogin}
            onReset={() => set({ openAtLogin: false })}
          >
            <Switch checked={snapshot.openAtLogin} label="Abrir TermIA al iniciar sesión en la Mac" onChange={(on) => set({ openAtLogin: on })} />
          </Row>
          <SwitchRow
            s={s}
            k="reopenConsoles"
            label="Reabrir las consolas al volver a abrir TermIA"
            hint="Vuelven las mismas pestañas, en sus carpetas. Apagado, TermIA no guarda nada y borra lo guardado."
          />
          <SwitchRow
            s={s}
            k="resumeClaude"
            label="Retomar las sesiones de Claude"
            hint="Donde corría Claude al cerrar, la consola escribe sola claude --resume."
            disabled={!s.reopenConsoles}
            indent
          />
        </Section>
        <Section title="Terminal">
          <NumberRow s={s} k="fontSize" label="Tamaño de letra" hint="En todas las consolas, también las abiertas." />
          <NumberRow s={s} k="lineHeight" label="Interlineado" hint="El espacio entre las líneas de las consolas." />
          <SwitchRow s={s} k="cursorBlink" label="Cursor que parpadea" />
          <SwitchRow
            s={s}
            k="inlineSuggestions"
            label="Sugerencias en línea"
            hint="El resto probable del comando, en texto tenue. Tab o → lo aceptan."
          />
          <NumberRow
            s={s}
            k="scrollback"
            label="Líneas que se guardan"
            hint="Lo que cada consola guarda hacia arriba. Al achicarlo, se pierden las líneas más viejas."
          />
        </Section>
        <Section title="Avisos de Claude">
          <SwitchRow s={s} k="notifications" label="Notificación de macOS" hint="El aviso en la pestaña y en Consolas sigue siempre." />
          <SwitchRow s={s} k="notificationSound" label="Sonido" hint="El de esa notificación." disabled={!s.notifications} indent />
          <SwitchRow s={s} k="dockBadge" label="Número en el Dock" hint="Los avisos pendientes en el ícono del Dock." />
        </Section>
        <Section title="GitLab">
          <SwitchRow
            s={s}
            k="pipelineNotices"
            label="Avisar cuando termina un pipeline"
            hint="Una notificación de macOS cuando termina un pipeline que TermIA vio corriendo, con el sonido de los avisos de Claude."
            disabled={!s.notifications}
          />
        </Section>
        <Section title="Otros">
          <SwitchRow s={s} k="editorShortcuts" label="Atajos en la barra del editor" hint="⌘S Guardar, ⌘W Cerrar, ⌘F Buscar y ⌘Z Deshacer, al pie del editor." />
          <SwitchRow s={s} k="trayIcon" label="Ícono en la barra de menú de macOS" hint="Con los límites de Claude, la Mac despierta y los servicios." />
        </Section>
      </div>
    </div>
  )
}
