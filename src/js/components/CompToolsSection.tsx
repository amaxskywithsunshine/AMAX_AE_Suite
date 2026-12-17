import { type ReactElement, useState } from 'react';

export interface CompToolsSectionProps {
  disabled: boolean;
  onRunScript: (script: string, label: string) => Promise<void>;
}

interface CompToolAction {
  id: string;
  label: string;
  title: string;
  script: string;
  icon: ReactElement;
}

/**
 * Builds the ExtendScript call for Smart Trimmed Pre-Comp, using JSON.stringify
 * so quotes or backslashes in user-entered names never break JSX evaluation.
 */
function buildSmartPrecompScript(rawName: string, handleFrames: number): string {
  const trimmedName = rawName.trim();
  const safeHandleFrames = Number.isFinite(handleFrames) && handleFrames > 0 ? Math.floor(handleFrames) : 0;
  const options: { name?: string; handleFrames: number } = {
    handleFrames: safeHandleFrames
  };
  if (trimmedName.length > 0) {
    options.name = trimmedName;
  }
  return `fastLayer_smartTrimmedPrecomp(${JSON.stringify(options)})`;
}

const COMP_STATIC_ACTIONS: readonly CompToolAction[] = [
  {
    id: 'safe-guide',
    label: 'Safe Guide',
    title: 'Create non-rendering Rule-of-Thirds & Safe-Zone Guide layer',
    script: 'fastLayer_createCompSizedLayer("guide")',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="5" width="16" height="14" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
        <path d="M9.33 5v14M14.67 5v14M4 9.67h16M4 14.33h16" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.75" />
      </svg>
    )
  },
  {
    id: 'crop-roi',
    label: 'Crop ROI',
    title: 'Crop Composition to Region of Interest',
    script: 'fastLayer_cropCompToBounds("roi", 0)',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7 3v14h14M17 21V7H3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="9.5" y="9.5" width="5" height="5" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 1.5" />
      </svg>
    )
  },
  {
    id: 'crop-sel',
    label: 'Crop Sel',
    title: 'Crop Composition to selected layers bounds',
    script: 'fastLayer_cropCompToBounds("selection", 0)',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7 3v14h14M17 21V7H3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="9.5" y="9.5" width="5" height="5" fill="currentColor" fillOpacity="0.75" />
      </svg>
    )
  },
  {
    id: 'invert-order',
    label: 'Invert Order',
    title: 'Reverse stacking order of selected layers in place',
    script: 'fastLayer_invertLayerOrder()',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M8 5v14m0 0-3-3m3 3 3-3M16 19V5m0 0-3 3m3-3 3 3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
];

/**
 * Modular CEP panel section for Composition & Pre-Comp utilities (Milestone 3).
 * Uses inline inputs instead of modal prompts so CEP rendering is never blocked.
 */
export function CompToolsSection({ disabled, onRunScript }: CompToolsSectionProps): ReactElement {
  const [precompName, setPrecompName] = useState<string>('');
  const [handleFrames, setHandleFrames] = useState<number>(0);

  const handleFramesChange = (rawValue: string): void => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setHandleFrames(0);
      return;
    }
    setHandleFrames(Math.floor(parsed));
  };

  const handleSmartPrecomp = (): void => {
    const script = buildSmartPrecompScript(precompName, handleFrames);
    void onRunScript(script, 'Smart Pre-Comp');
  };

  return (
    <div className="ae-comp-section">
      <div className="ae-comp-inputs" role="group" aria-label="Pre-Comp Options">
        <input
          type="text"
          className="ae-input"
          value={precompName}
          onChange={(e) => setPrecompName(e.target.value)}
          placeholder="Pre-Comp Name..."
          aria-label="Pre-Comp name"
        />
        <input
          type="number"
          className="ae-input ae-input-num"
          min={0}
          step={1}
          value={handleFrames}
          onChange={(e) => handleFramesChange(e.target.value)}
          title="Handle frames added before/after trimmed pre-comp span"
          aria-label="Handle frames"
        />
      </div>

      <div className="ae-comp-grid" role="group" aria-label="Comp & Pre-Comp Utilities">
        <button
          type="button"
          className="ae-btn ae-action-btn"
          title="Smart Pre-Comp trimmed to selected layers span + handles"
          aria-label="Smart Pre-Comp"
          disabled={disabled}
          onClick={handleSmartPrecomp}
        >
          <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="4" y="5" width="16" height="14" rx="1.8" stroke="currentColor" strokeWidth="1.6" />
            <path d="M8 9h8v6H8z" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.4" />
            <path d="M4 12h4M16 12h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span className="ae-btn-label">Smart Pre-Comp</span>
        </button>

        {COMP_STATIC_ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            className="ae-btn ae-action-btn"
            title={action.title}
            aria-label={action.label}
            disabled={disabled}
            onClick={() => void onRunScript(action.script, action.label)}
          >
            {action.icon}
            <span className="ae-btn-label">{action.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default CompToolsSection;
