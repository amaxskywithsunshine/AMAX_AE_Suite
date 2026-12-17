import { type ReactElement, useEffect, useRef, useState } from 'react';
import {
  type ConfigStore,
  type KeybindPrefs,
  getSharedConfigStore
} from '../lib/configStore';

export interface KeybindSettingsSectionProps {
  configStore?: ConfigStore;
  onOpenFxConsole?: () => void;
}

type KeybindField = keyof KeybindPrefs;

export function KeybindSettingsSection({
  configStore,
  onOpenFxConsole
}: KeybindSettingsSectionProps): ReactElement {
  const resolvedStore = configStore ?? getSharedConfigStore();
  const [fxConsoleKeybind, setFxConsoleKeybind] = useState<string>('');
  const [alignCenterKeybind, setAlignCenterKeybind] = useState<string>('');

  // Tracks keybind fields edited before initial async readConfig() completes so hydration never overwrites early user input.
  const dirtyKeybindsRef = useRef<Set<KeybindField>>(new Set());

  useEffect(() => {
    let cancelled = false;
    dirtyKeybindsRef.current.clear();

    void resolvedStore.readConfig().then((cfg) => {
      if (cancelled) {
        return;
      }
      if (!dirtyKeybindsRef.current.has('fxConsole')) {
        setFxConsoleKeybind(cfg.keybinds?.fxConsole ?? '');
      }
      if (!dirtyKeybindsRef.current.has('alignCenter')) {
        setAlignCenterKeybind(cfg.keybinds?.alignCenter ?? '');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [resolvedStore]);

  const handleKeybindChange = (field: KeybindField, value: string): void => {
    dirtyKeybindsRef.current.add(field);
    if (field === 'fxConsole') {
      setFxConsoleKeybind(value);
    } else {
      setAlignCenterKeybind(value);
    }

    void resolvedStore.updateConfig((current) => ({
      keybinds: {
        ...current.keybinds,
        [field]: value
      }
    }));
  };

  return (
    <section
      className="ae-keybind-section"
      data-testid="keybind-settings-section"
      aria-label="Keybind Settings"
    >
      <div className="ae-keybind-card">
        <div className="ae-keybind-header">
          <span className="ae-keybind-title">Keybinds &amp; Settings</span>
        </div>

        <label className="ae-keybind-field">
          <span className="ae-keybind-label">FX-Console Keybind</span>
          <input
            type="text"
            className="ae-input"
            value={fxConsoleKeybind}
            placeholder="Ctrl+Space"
            aria-label="FX-Console keybind"
            onChange={(e) => handleKeybindChange('fxConsole', e.target.value)}
          />
        </label>

        <label className="ae-keybind-field">
          <span className="ae-keybind-label">Align Center Keybind</span>
          <input
            type="text"
            className="ae-input"
            value={alignCenterKeybind}
            placeholder="Ctrl+Alt+C"
            aria-label="Align Center keybind"
            onChange={(e) => handleKeybindChange('alignCenter', e.target.value)}
          />
        </label>

        <div className="ae-keybind-notes">
          <p className="ae-keybind-notes-title">AE Hotkey Scripts (Edit &gt; Keyboard Shortcuts)</p>
          <ul className="ae-keybind-script-list">
            <li>
              <code className="ae-keybind-code">dist/cep/scripts/AE_Suite_FX_Console.jsx</code>
            </li>
            <li>
              <code className="ae-keybind-code">dist/cep/scripts/AE_Suite_Align_Center.jsx</code>
            </li>
          </ul>
          <p className="ae-keybind-note-text">
            CEP <code>registerKeyEventsInterest()</code> only captures keys while a CEP panel has OS
            focus. Native global <code>Ctrl+Space</code> capture is a P3 C++ AEGP <code>.aex</code>{' '}
            feature unless an optional Windows global-hotkey helper is enabled.
          </p>
        </div>

        <button
          type="button"
          className="ae-btn ae-keybind-launch-btn"
          title="Launch FX-Console"
          aria-label="Launch FX-Console"
          onClick={() => onOpenFxConsole?.()}
        >
          <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="5.5" stroke="currentColor" strokeWidth="1.7" />
            <path d="M14.7 14.7L19 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span>Launch FX-Console</span>
        </button>
      </div>
    </section>
  );
}

export default KeybindSettingsSection;
