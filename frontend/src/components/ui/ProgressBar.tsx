interface ProgressBarProps {
  value: number; // 0-100
  className?: string;
  overdue?: boolean;
}

export function ProgressBar({ value, className = "", overdue = false }: ProgressBarProps) {
  const clampedValue = Math.min(100, Math.max(0, value));
  const fillColor = overdue
    ? "bg-accent-red"
    : clampedValue >= 90
    ? "bg-[#10B981]"
    : "bg-accent-yellow";

  return (
    <div
      className={`w-full h-3 border-2 border-border-brut bg-bg-base ${className}`}
      role="progressbar"
      aria-valuenow={clampedValue}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full transition-all duration-300 ${fillColor}`}
        style={{ width: `${clampedValue}%` }}
      />
    </div>
  );
}