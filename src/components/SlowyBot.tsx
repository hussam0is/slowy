import type { SlowyMood } from '../types/slowy';

interface SlowyBotProps {
  mood: SlowyMood;
  inCameraZone?: boolean;
  size?: number;
  onClick?: () => void;
  ariaLabel?: string;
}

const MOOD_PALETTE: Record<
  SlowyMood,
  { body: string; bodyDeep: string; glow: string; eye: string; cheek: string }
> = {
  yellow: {
    body: '#facc15',
    bodyDeep: '#d97706',
    glow: 'rgba(250, 204, 21, 0.35)',
    eye: '#fef08a',
    cheek: '#fde047',
  },
  green: {
    body: '#22c55e',
    bodyDeep: '#15803d',
    glow: 'rgba(34, 197, 94, 0.36)',
    eye: '#86efac',
    cheek: '#4ade80',
  },
  red: {
    body: '#ef4444',
    bodyDeep: '#b91c1c',
    glow: 'rgba(239, 68, 68, 0.42)',
    eye: '#fca5a5',
    cheek: '#f87171',
  },
};

export function SlowyBot({
  mood,
  inCameraZone = false,
  size = 64,
  onClick,
  ariaLabel = 'Open Slowy AI co-pilot',
}: SlowyBotProps) {
  const palette = MOOD_PALETTE[mood];

  const mouthPath =
    mood === 'green'
      ? 'M 38 66 Q 50 76 62 66'
      : mood === 'red'
        ? 'M 39 73 Q 50 64 61 73'
        : 'M 41 68 Q 50 71 59 68';

  const leftBrow = mood === 'red' ? 'M 31 46 L 44 50' : mood === 'green' ? 'M 32 45 Q 38 41 44 45' : 'M 32 46 L 44 46';
  const rightBrow = mood === 'red' ? 'M 69 46 L 56 50' : mood === 'green' ? 'M 56 45 Q 62 41 68 45' : 'M 56 46 L 68 46';

  return (
    <button
      type="button"
      className={`slowy-bot-btn slowy-mood-${mood} ${inCameraZone ? 'slowy-radar-active' : ''}`}
      style={{
        width: size,
        height: size,
        filter: `drop-shadow(0 8px 18px ${palette.glow})`,
      }}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      <svg viewBox="0 0 100 108" width={size} height={size} role="img" aria-hidden="true">
        <defs>
          <radialGradient id={`slowy-shell-${mood}`} cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor={palette.cheek} />
            <stop offset="55%" stopColor={palette.body} />
            <stop offset="100%" stopColor={palette.bodyDeep} />
          </radialGradient>
        </defs>

        {/* Radar antenna stem */}
        <line
          x1="50"
          y1="22"
          x2="50"
          y2="12"
          stroke={palette.bodyDeep}
          strokeWidth="4"
          strokeLinecap="round"
        />
        {inCameraZone && (
          <circle
            className="slowy-antenna-ring"
            cx="50"
            cy="9"
            r="8"
            fill="none"
            stroke={palette.body}
            strokeWidth="2.5"
          />
        )}
        <circle cx="50" cy="9" r="5" fill={palette.body} stroke="#0f172a" strokeWidth="2" />

        {/* Rounded teardrop AI body */}
        <path
          d="M 50 20 C 74 20 88 38 88 60 C 88 83 72 96 50 96 C 28 96 12 83 12 60 C 12 38 26 20 50 20 Z"
          fill={`url(#slowy-shell-${mood})`}
          stroke="#0f172a"
          strokeWidth="3"
        />

        {/* Specular highlight */}
        <ellipse cx="33" cy="33" rx="9" ry="4.5" transform="rotate(-24 33 33)" fill="rgba(255,255,255,0.42)" />

        {/* Dark glass visor */}
        <rect
          x="22"
          y="40"
          width="56"
          height="39"
          rx="16"
          fill="#0b1120"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1.5"
        />

        {/* Expressive eyebrows */}
        <path
          d={leftBrow}
          stroke={palette.eye}
          strokeWidth="2.6"
          strokeLinecap="round"
          fill="none"
          style={{ transition: 'd 0.25s ease' }}
        />
        <path
          d={rightBrow}
          stroke={palette.eye}
          strokeWidth="2.6"
          strokeLinecap="round"
          fill="none"
          style={{ transition: 'd 0.25s ease' }}
        />

        {/* Eyes (blink animation via CSS) */}
        <g className="slowy-eyes">
          <ellipse cx="38" cy="56" rx="5.2" ry={mood === 'red' ? 4.4 : 5.5} fill={palette.eye} />
          <ellipse cx="62" cy="56" rx="5.2" ry={mood === 'red' ? 4.4 : 5.5} fill={palette.eye} />
          <circle cx="36.5" cy="54" r="1.7" fill="#ffffff" />
          <circle cx="60.5" cy="54" r="1.7" fill="#ffffff" />
        </g>

        {/* Expressive mouth */}
        <path
          d={mouthPath}
          stroke={palette.eye}
          strokeWidth="3.2"
          strokeLinecap="round"
          fill="none"
        />

        {/* Base shadow nub / hover wheels */}
        <rect x="29" y="94" width="14" height="6" rx="3" fill="#0f172a" />
        <rect x="57" y="94" width="14" height="6" rx="3" fill="#0f172a" />
      </svg>
    </button>
  );
}
