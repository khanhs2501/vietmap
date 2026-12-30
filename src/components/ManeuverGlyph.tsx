import type { ManeuverIconType } from '../types/map';

interface ManeuverGlyphProps {
  type: ManeuverIconType;
  exitNumber?: number;
  bearingAfter?: number;
  className?: string;
}

/**
 * Highway-grade directional turn-by-turn glyphs styled for Vietnam right-hand
 * traffic (including counter-clockwise roundabouts with live exit numbers).
 * Uses `currentColor` so it adapts cleanly across light, dark, green HUD, and AR cards.
 */
export function ManeuverGlyph({
  type,
  exitNumber,
  className = 'w-6 h-6',
}: ManeuverGlyphProps) {
  const common = {
    viewBox: '0 0 32 32',
    fill: 'none',
    className,
    'aria-hidden': true as const,
  };

  const renderRoundabout = (
    activeArcAndExit: React.ReactNode,
    arrowHead: React.ReactNode,
  ) => (
    <svg {...common}>
      {/* Faint complete roundabout ring */}
      <circle
        cx="16"
        cy="16"
        r="7"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeOpacity="0.28"
      />
      {/* Entry stem from bottom (6 o'clock) */}
      <path
        d="M16 29V23"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      {/* Active counter-clockwise circulation arc + exit stem */}
      {activeArcAndExit}
      {arrowHead}
      {/* Optional exit number centered inside the roundabout */}
      {exitNumber !== undefined && exitNumber > 0 && (
        <text
          x="16"
          y="19.3"
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="800"
          fill="currentColor"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {exitNumber}
        </text>
      )}
    </svg>
  );

  switch (type) {
    case 'depart':
      return (
        <svg {...common}>
          <circle cx="16" cy="24.5" r="3.5" fill="currentColor" />
          <path
            d="M16 19.5V10.5"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path d="M16 3.5L10 12H22L16 3.5Z" fill="currentColor" />
        </svg>
      );

    case 'arrive':
      return (
        <svg {...common}>
          <path
            d="M16 3.5C10.75 3.5 6.5 7.75 6.5 13C6.5 19.75 16 28.5 16 28.5C16 28.5 25.5 19.75 25.5 13C25.5 7.75 21.25 3.5 16 3.5Z"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinejoin="round"
            fill="currentColor"
            fillOpacity="0.18"
          />
          <circle cx="16" cy="13" r="4" fill="currentColor" />
        </svg>
      );

    case 'straight':
      return (
        <svg {...common}>
          <path
            d="M10 27V18M22 27V18"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeOpacity="0.22"
          />
          <path
            d="M16 28V11.5"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <path d="M16 3.5L9.2 13H22.8L16 3.5Z" fill="currentColor" />
        </svg>
      );

    case 'left':
      return (
        <svg {...common}>
          <path
            d="M19 28V6.5"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity="0.25"
          />
          <path
            d="M19 28V17C19 15.34 17.66 14 16 14H10.5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M3.5 14L11.5 8.5V19.5L3.5 14Z" fill="currentColor" />
        </svg>
      );

    case 'right':
      return (
        <svg {...common}>
          <path
            d="M13 28V6.5"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity="0.25"
          />
          <path
            d="M13 28V17C13 15.34 14.34 14 16 14H21.5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M28.5 14L20.5 8.5V19.5L28.5 14Z" fill="currentColor" />
        </svg>
      );

    case 'sharp-left':
      return (
        <svg {...common}>
          <path
            d="M20.5 28V6"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.25"
          />
          <path
            d="M20.5 28V12.5C20.5 10.6 18.2 9.7 16.9 11L9.5 18.4"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M4.5 23.4L7.2 13.7L14.2 20.7L4.5 23.4Z" fill="currentColor" />
        </svg>
      );

    case 'sharp-right':
      return (
        <svg {...common}>
          <path
            d="M11.5 28V6"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.25"
          />
          <path
            d="M11.5 28V12.5C11.5 10.6 13.8 9.7 15.1 11L22.5 18.4"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M27.5 23.4L24.8 13.7L17.8 20.7L27.5 23.4Z" fill="currentColor" />
        </svg>
      );

    case 'slight-left':
      return (
        <svg {...common}>
          <path
            d="M18.5 28V6.5"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.25"
          />
          <path
            d="M18.5 28V19.5C18.5 18.1 17.95 16.75 16.96 15.76L10.5 9.3"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M5.5 4.3L15.1 7.1L8.3 13.9L5.5 4.3Z" fill="currentColor" />
        </svg>
      );

    case 'slight-right':
      return (
        <svg {...common}>
          <path
            d="M13.5 28V6.5"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.25"
          />
          <path
            d="M13.5 28V19.5C13.5 18.1 14.05 16.75 15.04 15.76L21.5 9.3"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M26.5 4.3L16.9 7.1L23.7 13.9L26.5 4.3Z" fill="currentColor" />
        </svg>
      );

    case 'uturn':
      return (
        <svg {...common}>
          <path
            d="M21.5 28V12.5C21.5 9.19 18.81 6.5 15.5 6.5C12.19 6.5 9.5 9.19 9.5 12.5V20.5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M9.5 27.5L4 19.5H15L9.5 27.5Z" fill="currentColor" />
        </svg>
      );

    case 'uturn-right':
      return (
        <svg {...common}>
          <path
            d="M10.5 28V12.5C10.5 9.19 13.19 6.5 16.5 6.5C19.81 6.5 22.5 9.19 22.5 12.5V20.5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M22.5 27.5L17 19.5H28L22.5 27.5Z" fill="currentColor" />
        </svg>
      );

    case 'roundabout-right':
      return renderRoundabout(
        <path
          d="M16 23A7 7 0 0 0 23 16H25"
          stroke="currentColor"
          strokeWidth="3.1"
          strokeLinecap="round"
        />,
        <path d="M30 16L23.8 11.4V20.6L30 16Z" fill="currentColor" />,
      );

    case 'roundabout-straight':
      return renderRoundabout(
        <path
          d="M16 23A7 7 0 0 0 16 9V7"
          stroke="currentColor"
          strokeWidth="3.1"
          strokeLinecap="round"
        />,
        <path d="M16 2L11.4 8.2H20.6L16 2Z" fill="currentColor" />,
      );

    case 'roundabout-left':
      return renderRoundabout(
        <path
          d="M16 23A7 7 0 1 0 9 16H7"
          stroke="currentColor"
          strokeWidth="3.1"
          strokeLinecap="round"
        />,
        <path d="M2 16L8.2 11.4V20.6L2 16Z" fill="currentColor" />,
      );

    case 'roundabout-uturn':
      return renderRoundabout(
        <path
          d="M16 23A7 7 0 1 0 11.05 20.95L8 24"
          stroke="currentColor"
          strokeWidth="3.1"
          strokeLinecap="round"
        />,
        <path d="M4.2 27.8L6.1 19.8L12.2 25.9L4.2 27.8Z" fill="currentColor" />,
      );

    case 'roundabout':
      return renderRoundabout(
        <path
          d="M16 23A7 7 0 0 0 20.95 11.05L23.8 8.2"
          stroke="currentColor"
          strokeWidth="3.1"
          strokeLinecap="round"
        />,
        <path d="M27.8 4.2L19.8 6.1L25.9 12.2L27.8 4.2Z" fill="currentColor" />,
      );

    case 'fork-left':
      return (
        <svg {...common}>
          <path
            d="M16 18L22.5 10.5"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity="0.28"
          />
          <path
            d="M16 28V18L9.8 10.5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M5.2 5L14.5 7.7L7.5 13.7L5.2 5Z" fill="currentColor" />
        </svg>
      );

    case 'fork-right':
      return (
        <svg {...common}>
          <path
            d="M16 18L9.5 10.5"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity="0.28"
          />
          <path
            d="M16 28V18L22.2 10.5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M26.8 5L17.5 7.7L24.5 13.7L26.8 5Z" fill="currentColor" />
        </svg>
      );

    case 'fork':
      return (
        <svg {...common}>
          <path
            d="M16 28V17.5M16 17.5L9.8 10.5M16 17.5L22.2 10.5"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M5.5 5.2L14 7.8L7.5 13.4L5.5 5.2Z" fill="currentColor" />
          <path d="M26.5 5.2L18 7.8L24.5 13.4L26.5 5.2Z" fill="currentColor" />
        </svg>
      );

    case 'ramp-left':
      return (
        <svg {...common}>
          <path
            d="M20.5 28V6.5"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.28"
          />
          <path
            d="M20.5 28V20C20.5 15.2 16.5 12.2 10.2 9.4"
            stroke="currentColor"
            strokeWidth="3.3"
            strokeLinecap="round"
          />
          <path d="M4.5 6.8L14 6.1L10.3 14.3L4.5 6.8Z" fill="currentColor" />
        </svg>
      );

    case 'ramp-right':
      return (
        <svg {...common}>
          <path
            d="M11.5 28V6.5"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.28"
          />
          <path
            d="M11.5 28V20C11.5 15.2 15.5 12.2 21.8 9.4"
            stroke="currentColor"
            strokeWidth="3.3"
            strokeLinecap="round"
          />
          <path d="M27.5 6.8L18 6.1L21.7 14.3L27.5 6.8Z" fill="currentColor" />
        </svg>
      );

    case 'merge-left':
      return (
        <svg {...common}>
          <path
            d="M19.5 28V11"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.28"
          />
          <path
            d="M9 27.5C9 20.5 19.5 19 19.5 11.5"
            stroke="currentColor"
            strokeWidth="3.3"
            strokeLinecap="round"
          />
          <path d="M19.5 4L13.5 12.5H25.5L19.5 4Z" fill="currentColor" />
        </svg>
      );

    case 'merge-right':
      return (
        <svg {...common}>
          <path
            d="M12.5 28V11"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeOpacity="0.28"
          />
          <path
            d="M23 27.5C23 20.5 12.5 19 12.5 11.5"
            stroke="currentColor"
            strokeWidth="3.3"
            strokeLinecap="round"
          />
          <path d="M12.5 4L6.5 12.5H18.5L12.5 4Z" fill="currentColor" />
        </svg>
      );

    case 'merge':
      return (
        <svg {...common}>
          <path
            d="M9 27.5C9 20.5 16 18.5 16 11.5M23 27.5C23 20.5 16 18.5 16 11.5"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path d="M16 4L10 12.5H22L16 4Z" fill="currentColor" />
        </svg>
      );

    case 'ferry':
      return (
        <svg {...common}>
          <path
            d="M7 18.5L9.5 11.5H22.5L25 18.5M12.5 11.5V7.5H19.5V11.5"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M4.5 18.5H27.5L24.5 23.5H7.5L4.5 18.5Z"
            fill="currentColor"
            fillOpacity="0.88"
          />
          <path
            d="M4.5 27.2C6.5 25.5 8.5 25.5 10.5 27.2C12.5 28.9 14.5 28.9 16.5 27.2C18.5 25.5 20.5 25.5 22.5 27.2C24.5 28.9 26.5 28.9 27.5 27.2"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}
