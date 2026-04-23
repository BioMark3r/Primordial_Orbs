import worldMapCleanAsset from "../assets/world-map-clean.svg";
import "../styles/region-world-map.css";

export type RegionKey =
  | "us-east-1"
  | "us-west-2"
  | "eu-west-1"
  | "eu-central-1"
  | "ap-southeast-1"
  | "local";

type RegionAnchor = {
  x: number;
  y: number;
  label: string;
};

const REGION_ANCHORS: Record<RegionKey, RegionAnchor> = {
  "us-east-1": { x: 28, y: 36, label: "US East" },
  "us-west-2": { x: 18, y: 35, label: "US West" },
  "eu-west-1": { x: 47, y: 31, label: "EU West" },
  "eu-central-1": { x: 52, y: 30, label: "EU Central" },
  "ap-southeast-1": { x: 77, y: 56, label: "AP Southeast" },
  local: { x: 50, y: 84, label: "Local / Unassigned" },
};

export type RegionWorldMapProps = {
  selectedRegion?: RegionKey | null;
  highlightedRegion?: RegionKey | null;
  onRegionSelect?: (region: RegionKey) => void;
  showLocalAnchor?: boolean;
  className?: string;
};

export function RegionWorldMap({
  selectedRegion,
  highlightedRegion,
  onRegionSelect,
  showLocalAnchor = true,
  className,
}: RegionWorldMapProps) {
  const keys = (Object.keys(REGION_ANCHORS) as RegionKey[]).filter((key) => showLocalAnchor || key !== "local");

  return (
    <div className={["region-world-map", className].filter(Boolean).join(" ")}>
      <img src={worldMapCleanAsset} alt="World map" className="region-world-map__asset" draggable={false} />
      <svg viewBox="0 0 100 100" className="region-world-map__overlay" aria-hidden="true">
        {keys.map((key) => {
          const anchor = REGION_ANCHORS[key];
          const selected = selectedRegion === key;
          const highlighted = highlightedRegion === key;
          return (
            <g
              key={key}
              className="region-world-map__dot-group"
              style={{ transform: `translate(${anchor.x}px, ${anchor.y}px)` }}
              onClick={() => onRegionSelect?.(key)}
            >
              <circle
                className="region-world-map__dot-pulse"
                r={selected || highlighted ? 2.5 : 1.8}
                opacity={selected || highlighted ? 0.35 : 0.16}
              />
              <circle
                className="region-world-map__dot-core"
                r={selected ? 1.25 : highlighted ? 1.15 : 1}
                data-selected={selected ? "true" : "false"}
                data-highlighted={highlighted ? "true" : "false"}
              />
              <title>{anchor.label}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export { REGION_ANCHORS };
