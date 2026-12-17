import { type ReactElement, useState } from 'react';

export interface LayerToolsSectionProps {
  disabled: boolean;
  onRunScript: (script: string, label: string) => Promise<void>;
  onSyncStatus: () => Promise<void>;
  onInvalidInput: (message: string) => void;
}

interface LayerStaticAction {
  id: string;
  label: string;
  title: string;
  script: string;
  icon: ReactElement;
}

const LAYER_CREATOR_ACTIONS: readonly LayerStaticAction[] = [
  {
    id: 'adj-layer',
    label: 'Adj Layer',
    title: 'Create Comp-sized Adjustment Layer trimmed to Work Area',
    script: 'fastLayer_createCompSizedLayer("adjustment")',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 4.5a7.5 7.5 0 0 1 0 15V4.5z" fill="currentColor" fillOpacity="0.8" />
      </svg>
    )
  },
  {
    id: 'bg-solid',
    label: 'BG Solid',
    title: 'Create Comp-sized Background Solid at bottom of stack',
    script: 'fastLayer_createCompSizedLayer("bg_solid")',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect
          x="4"
          y="5"
          width="16"
          height="14"
          rx="1.8"
          fill="currentColor"
          fillOpacity="0.28"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <path d="M7 15h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    )
  },
  {
    id: 'comp-null',
    label: 'Comp Null',
    title: 'Create centered Comp Null trimmed to Work Area',
    script: 'fastLayer_createCompSizedLayer("null")',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect
          x="4.5"
          y="4.5"
          width="15"
          height="15"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeDasharray="3 2"
        />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      </svg>
    )
  },
  {
    id: 'bg-shape',
    label: 'BG Shape',
    title: 'Create Comp-sized Background Shape Layer at bottom of stack',
    script: 'fastLayer_createCompSizedLayer("bg_shape")',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect
          x="4"
          y="5"
          width="16"
          height="14"
          rx="1.8"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <path
          d="M8.5 14.5L12 8.5l3.5 6h-7z"
          fill="currentColor"
          fillOpacity="0.7"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    )
  },
  {
    id: 'trim-work-area',
    label: 'Trim Work Area',
    title: 'Trim selected layers to Composition Work Area',
    script: 'fastLayer_trimLayersToWorkArea()',
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 5v14M19 5v14M7 12h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path
          d="M10 9l-3 3 3 3M14 9l3 3-3 3"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
];

/**
 * Modular CEP panel section for Layer creation, trimming, batch renaming, and AE sync.
 * Uses inline inputs instead of modal prompts so CEP rendering is never blocked.
 */
export function LayerToolsSection({
  disabled,
  onRunScript,
  onSyncStatus,
  onInvalidInput
}: LayerToolsSectionProps): ReactElement {
  const [renamePrefix, setRenamePrefix] = useState<string>('Layer');

  const handleBatchRename = (): void => {
    const trimmed = renamePrefix.trim();
    if (!trimmed) {
      onInvalidInput('Enter a non-empty rename prefix');
      return;
    }
    void onRunScript(`fastLayer_batchRenameLayers(${JSON.stringify(trimmed)})`, 'Batch Rename');
  };

  return (
    <div className="ae-actions-section">
      <div className="ae-rename-row">
        <input
          type="text"
          className="ae-input"
          value={renamePrefix}
          onChange={(e) => setRenamePrefix(e.target.value)}
          placeholder="Prefix..."
          aria-label="Batch rename prefix"
        />
      </div>

      <div className="ae-actions-grid" role="group" aria-label="Layer Utilities">
        {LAYER_CREATOR_ACTIONS.map((action) => (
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

        <button
          type="button"
          className="ae-btn ae-action-btn"
          title="Batch Rename selected layers sequentially"
          aria-label="Batch Rename"
          disabled={disabled}
          onClick={handleBatchRename}
        >
          <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 7h10M4 12h7M4 17h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M16 14l4-4 1.5 1.5-4 4H16V14z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
          <span className="ae-btn-label">Batch Rename</span>
        </button>

        <button
          type="button"
          className="ae-btn ae-action-btn"
          title="Sync AE project status with MCP bridge"
          aria-label="Sync Status"
          disabled={disabled}
          onClick={() => void onSyncStatus()}
        >
          <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M4 12a8 8 0 0 1 13.66-5.66L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.66 5.66L4 15.5M4 20v-4.5h4.5"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="ae-btn-label">Sync Status</span>
        </button>
      </div>
    </div>
  );
}

export default LayerToolsSection;
