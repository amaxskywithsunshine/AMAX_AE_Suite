import { type ReactElement } from 'react';

export type ToolboxTab = 'curve' | 'exr' | 'staircase' | 'palette' | 'audio';

export interface ToolboxSectionProps {
  activeTab: ToolboxTab;
}

interface ToolboxMeta {
  id: ToolboxTab;
  title: string;
  phase: string;
  summary: string;
  capabilities: readonly string[];
  icon: ReactElement;
}

export const TOOLBOX_TABS: readonly ToolboxMeta[] = [
  {
    id: 'curve',
    title: 'Curve Editor',
    phase: 'P2 Roadmap',
    summary: 'Cubic-bezier Value Graph Pad with Separate Dimensions easing and preset sync.',
    capabilities: [
      'Interactive SVG handle pad for X/Y/Z curves',
      'Copy & paste influence/speed easing across keyframes',
      'Custom curve presets stored in config.json'
    ],
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 18C9 18 8 6 14 6c3 0 4 4 6 4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="4" cy="18" r="1.8" fill="currentColor" />
        <circle cx="20" cy="10" r="1.8" fill="currentColor" />
        <path d="M9 18h3M14 6h3" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.65" />
      </svg>
    )
  },
  {
    id: 'exr',
    title: 'EXR Channel Suite',
    phase: 'P2 Roadmap',
    summary: 'Multi-channel OpenEXR pass extractor, Cryptomatte picker, and AOV comp builder.',
    capabilities: [
      'One-click EXtractoR pre-comp splitting for AOV passes',
      'Depth & Normal utility matte setup',
      '32-bpc linear workflow verification helpers'
    ],
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 4L4 8.5 12 13l8-4.5L12 4z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M4 12.5L12 17l8-4.5M4 16.5L12 21l8-4.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  },
  {
    id: 'staircase',
    title: 'Staircase Sequencer',
    phase: 'P2 Roadmap',
    summary: 'Frame-accurate layer & keyframe stagger sequencer with easing step curves.',
    capabilities: [
      'Ascending, descending, and center-out layer cascade',
      'Keyframe-only offset mode preserving layer in/out points',
      'Random jitter & exponential step timing'
    ],
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="5" width="7" height="3" rx="1" fill="currentColor" />
        <rect x="8.5" y="10.5" width="7" height="3" rx="1" fill="currentColor" fillOpacity="0.85" />
        <rect x="13" y="16" width="7" height="3" rx="1" fill="currentColor" fillOpacity="0.7" />
      </svg>
    )
  },
  {
    id: 'palette',
    title: 'Color Palette',
    phase: 'P2 Roadmap',
    summary: 'Shared swatch library with comp-wide expression color controller linking.',
    capabilities: [
      'Persistent swatch bank synced via config.json',
      'Bind Shape fills & Fill effects to Master Palette Null',
      'Contrast-safe dark UI swatch preview'
    ],
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="9.5" cy="9.5" r="1.5" fill="currentColor" />
        <circle cx="14.5" cy="9.5" r="1.5" fill="currentColor" />
        <circle cx="9.5" cy="14.5" r="1.5" fill="currentColor" />
        <circle cx="14.5" cy="14.5" r="1.5" fill="currentColor" />
      </svg>
    )
  },
  {
    id: 'audio',
    title: 'Audio Sync',
    phase: 'P2 Roadmap',
    summary: 'Beat marker generator and audio-amplitude slider driver for motion reactivity.',
    capabilities: [
      'Snap comp markers to BPM grid and transient peaks',
      'Convert Audio Amplitude keyframes with smooth falloff',
      'Link Scale, Opacity, or Position to frequency bands'
    ],
    icon: (
      <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 13v-2M8 16V8M12 19V5M16 15V9M20 13v-2"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    )
  }
];

/**
 * Compact Toolbox workspace rendering the 5 P2/P3 module scaffolds.
 */
export function ToolboxSection({ activeTab }: ToolboxSectionProps): ReactElement {
  const meta = TOOLBOX_TABS.find((item) => item.id === activeTab) ?? TOOLBOX_TABS[0];

  return (
    <div className="ae-toolbox-section" data-testid={`toolbox-${meta.id}`}>
      <div className="ae-toolbox-card">
        <div className="ae-toolbox-head">
          <div className="ae-toolbox-title-group">
            {meta.icon}
            <span className="ae-toolbox-title">{meta.title}</span>
          </div>
          <span className="ae-toolbox-badge">{meta.phase}</span>
        </div>
        <p className="ae-toolbox-summary">{meta.summary}</p>
        <ul className="ae-toolbox-list">
          {meta.capabilities.map((cap) => (
            <li key={cap}>{cap}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default ToolboxSection;
