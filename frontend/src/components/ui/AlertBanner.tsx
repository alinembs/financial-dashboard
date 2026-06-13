interface AlertItem {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface AlertBannerProps {
  items: AlertItem[];
}

export function AlertBanner({ items }: AlertBannerProps) {
  if (items.length === 0) return null;
  return (
    <div
      className="bg-[#1A1A1A] border-2 border-accent-red p-4 space-y-2"
      style={{ boxShadow: "4px 4px 0 #FF3B3B" }}
    >
      <p className="font-display font-bold uppercase text-xs text-accent-red tracking-wider mb-3">
        ⚠ Alertas
      </p>
      {items.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-4">
          <span className="font-mono text-sm text-text-primary">{item.message}</span>
          {item.actionLabel && item.onAction && (
            <button
              onClick={item.onAction}
              className="font-display font-bold uppercase text-xs text-accent-red border border-accent-red px-2 py-1 hover:bg-accent-red hover:text-bg-base transition-colors shrink-0"
            >
              {item.actionLabel}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}