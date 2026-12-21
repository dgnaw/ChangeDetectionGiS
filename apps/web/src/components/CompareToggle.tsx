import React from "react";

interface CompareToggleProps {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  years?: number[];
  /** Cặp năm so sánh [trái, phải] — mặc định 2016 vs 2024. */
  compareYears?: [number, number];
  onChangeYears?: (years: [number, number]) => void;
}

export const CompareToggle: React.FC<CompareToggleProps> = ({
  enabled,
  onToggle,
  years = [2016, 2018, 2020, 2022, 2024],
  compareYears = [2016, 2024],
  onChangeYears
}) => {
  const [left, right] = compareYears;
  const select = (value: number, ariaLabel: string, onChange: (v: number) => void) => (
    <select
      className="atlas-select"
      aria-label={ariaLabel}
      value={value}
      disabled={!enabled || !onChangeYears}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {years.map((y) => (
        <option key={y} value={y}>
          {y}
        </option>
      ))}
    </select>
  );

  return (
    <div className="atlas-card atlas-control-stack">
      <label className="atlas-check-row">
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
        <span style={{ fontWeight: 600 }}>
          Chế độ So sánh {left} vs {right}
        </span>
      </label>
      {enabled && (
        <div className="atlas-compare-pickers">
          Trái {select(left, "Năm bản đồ trái", (v) => onChangeYears?.([v, right]))} ⇄ Phải{" "}
          {select(right, "Năm bản đồ phải", (v) => onChangeYears?.([left, v]))}
        </div>
      )}
      {enabled && (
        <small className="atlas-helper-note">
          2 bản đồ được đồng bộ vị trí/zoom. Thanh thời gian tạm khóa.
        </small>
      )}
    </div>
  );
};
