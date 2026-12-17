export type IconName =
  | "play"
  | "pause"
  | "stop"
  | "prev"
  | "next"
  | "shuffle"
  | "repeat"
  | "repeatOne"
  | "volume"
  | "volumeMute"
  | "add"
  | "clear"
  | "remove"
  | "warning"
  | "music";

export interface IconProps {
  name: IconName;
  className?: string;
  size?: number;
}

function IconPaths({ name }: { name: IconName }) {
  switch (name) {
    case "play":
      return <path d="M4.5 2.5v11l9-5.5-9-5.5Z" fill="currentColor" />;
    case "pause":
      return (
        <>
          <rect x="3.5" y="2.5" width="3" height="11" rx="0.6" fill="currentColor" />
          <rect x="9.5" y="2.5" width="3" height="11" rx="0.6" fill="currentColor" />
        </>
      );
    case "stop":
      return <rect x="3" y="3" width="10" height="10" rx="1" fill="currentColor" />;
    case "prev":
      return (
        <>
          <rect x="3" y="3" width="1.8" height="10" rx="0.6" fill="currentColor" />
          <path d="M13 2.6v10.8L5.5 8 13 2.6Z" fill="currentColor" />
        </>
      );
    case "next":
      return (
        <>
          <path d="M3 2.6v10.8L10.5 8 3 2.6Z" fill="currentColor" />
          <rect x="11.2" y="3" width="1.8" height="10" rx="0.6" fill="currentColor" />
        </>
      );
    case "shuffle":
      return (
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M1.5 4.5h2.8l6.4 7h3.3" />
          <path d="M1.5 11.5h2.8l6.4-7h3.3" />
          <path d="M11.8 2.3 14.5 4.5l-2.7 2.2" />
        </g>
      );
    case "repeat":
      return (
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 6.2V5a1.5 1.5 0 0 1 1.5-1.5h7.8" />
          <path d="M13 9.8V11a1.5 1.5 0 0 1-1.5 1.5H3.7" />
          <path d="m10.6 1.8 2.2 1.7-2.2 1.7" />
          <path d="m5.4 9.8-2.2 1.7 2.2 1.7" />
        </g>
      );
    case "repeatOne":
      return (
        <>
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 6.2V5a1.5 1.5 0 0 1 1.5-1.5h7.8" />
            <path d="M13 9.8V11a1.5 1.5 0 0 1-1.5 1.5H3.7" />
            <path d="m10.6 1.8 2.2 1.7-2.2 1.7" />
            <path d="m5.4 9.8-2.2 1.7 2.2 1.7" />
          </g>
          <path
            d="M8.1 6.2v4M7.2 7l1-.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </>
      );
    case "volume":
      return (
        <>
          <path d="M2.5 6h2.2L8 3.3v9.4L4.7 10H2.5V6Z" fill="currentColor" />
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          >
            <path d="M10.3 5.4a3.8 3.8 0 0 1 0 5.2" />
            <path d="M12.2 3.8a6.2 6.2 0 0 1 0 8.4" />
          </g>
        </>
      );
    case "volumeMute":
      return (
        <>
          <path d="M2.5 6h2.2L8 3.3v9.4L4.7 10H2.5V6Z" fill="currentColor" />
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <path d="m10.4 5.6 3.4 3.4M13.8 5.6l-3.4 3.4" />
          </g>
        </>
      );
    case "add":
      return (
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <path d="M8 3v10M3 8h10" />
        </g>
      );
    case "clear":
      return (
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 4.5h10M6.2 4.5V3h3.6v1.5M4.4 4.5l.6 8.5h6l.6-8.5" />
          <path d="M6.6 7v3.6M9.4 7v3.6" />
        </g>
      );
    case "remove":
      return (
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        >
          <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
        </g>
      );
    case "warning":
      return (
        <>
          <path
            d="M8 2.2 14.2 13H1.8L8 2.2Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M8 6.2v3.3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="8" cy="11.2" r="0.8" fill="currentColor" />
        </>
      );
    case "music":
      return (
        <>
          <path
            d="M6.2 11.5V4.2l6.8-1.6v7.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <ellipse cx="4.7" cy="11.8" rx="1.8" ry="1.4" fill="currentColor" />
          <ellipse cx="11.5" cy="10.1" rx="1.8" ry="1.4" fill="currentColor" />
        </>
      );
  }
}

export function Icon({ name, className, size = 16 }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <IconPaths name={name} />
    </svg>
  );
}
