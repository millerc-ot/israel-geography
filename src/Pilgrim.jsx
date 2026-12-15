import { useId } from "react";

/** A pilgrim and his water skin. The skin fills as answers go right. */

export default function Pilgrim({ fill = 0, gain = false, label = "Pilgrim" }) {
  const clipId = `skin${useId().replace(/:/g, "")}`;
  const level = Math.max(0, Math.min(1, fill));
  const skinTop = 62 - 28 * level;
  return (
    <svg
      className={gain ? "pilgrim gain" : "pilgrim"}
      viewBox="0 0 92 108"
      role="img"
      aria-label={`${label}, water skin ${Math.round(level * 100)} percent full`}
    >
      <title>{label}</title>
      <ellipse cx="46" cy="100" rx="22" ry="4" fill="rgba(0,0,0,0.35)" />
      <path d="M38 46c-2 10-8 16-10 28-2 14 6 24 18 24s20-10 18-24c-2-12-8-18-10-28" fill="#d7b07a" />
      <path d="M40 48c2 6 10 6 12 0" fill="none" stroke="#f3ddb6" strokeWidth="2" />
      <circle cx="46" cy="28" r="12" fill="#c4a484" />
      <path d="M34 26c2-10 24-10 26 2-6 2-20 2-26-2z" fill="#6b5344" />
      <path d="M58 50c10 2 16 10 16 18" fill="none" stroke="#c4a484" strokeWidth="3" strokeLinecap="round" />
      <path d="M30 58c-8 4-10 14-6 20" fill="none" stroke="#c4a484" strokeWidth="3" strokeLinecap="round" />
      <g>
        <path d="M18 58c-8 2-12 16-8 28 3 8 14 10 18 2 4-10 2-26-10-30z" fill="#6b3a22" />
        <clipPath id={clipId}>
          <rect x="6" y={skinTop} width="28" height="40" />
        </clipPath>
        <path
          d="M16 64c-4 6-4 16 0 20 3 2 8 0 8-6 0-8-2-12-8-14z"
          fill="#7ec8de"
          clipPath={`url(#${clipId})`}
        />
        <path d="M20 56c2 4-2 6-4 4" fill="none" stroke="#3a2418" strokeWidth="1.5" />
      </g>
      <circle cx="42" cy="28" r="1.1" fill="#2a2118" />
      <circle cx="50" cy="28" r="1.1" fill="#2a2118" />
    </svg>
  );
}
