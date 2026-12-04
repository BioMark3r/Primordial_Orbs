import React, { useId } from "react";
import type { PlanetViz } from "../utils/planetViz";

type PlanetIconProps = {
  viz: PlanetViz;
  size?: number;
  label?: string;
  pulse?: boolean;
};

export function PlanetIcon({ viz, size = 44, label, pulse = false }: PlanetIconProps) {
  const gradientId = useId();
  const { PLANT, ANIMAL, SENTIENT, HIGH_TECH } = viz.colonizeCounts;
  return (
    <span className={`planet-icon${pulse ? " planet-icon--pulse" : ""}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        role="img"
        aria-label={label ?? "Planet icon"}
        aria-hidden={label ? undefined : true}
      >
        <defs>
          <radialGradient id={gradientId} cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor={viz.highlightColor} />
            <stop offset="55%" stopColor={viz.baseColor} />
            <stop offset="100%" stopColor={viz.shadowColor} />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="32" fill={`url(#${gradientId})`} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
        <circle cx="50" cy="50" r="38" fill="none" stroke={viz.highlightColor} strokeOpacity="0.35" strokeWidth="2" />
        {PLANT > 0 && <path d="M26 48 Q37 33 55 39 Q48 46 42 49 Q33 53 26 48Z" fill="#8bd69b" opacity="0.85" />}
        {ANIMAL > 0 && <path d="M47 61 Q54 54 64 56 Q59 60 55 65 Q51 64 47 61Z" fill="#ffd591" opacity="0.95" />}
        {SENTIENT > 0 && <path d="M50 31h4v4h-4z M61 44h4v4h-4z M37 60h4v4h-4z" fill="#fff4bd" />}
        {HIGH_TECH > 0 && (
          <>
            <ellipse cx="50" cy="50" rx="45" ry="16" transform="rotate(-25 50 50)" fill="none" stroke="#bbadff" strokeWidth="2.5" />
            <circle cx="84" cy="28" r="4" fill="#dcd2ff" />
          </>
        )}
      </svg>
    </span>
  );
}
