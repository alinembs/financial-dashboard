interface Tab {
  key: string;
  label: string;
  badge?: number;
}

interface TabSwitcherProps {
  tabs: Tab[];
  active: string;
  onChange: (key: string) => void;
}

export function TabSwitcher({ tabs, active, onChange }: TabSwitcherProps) {
  return (
    <div className="flex border-2 border-border-brut w-fit">
      {tabs.map((tab, i) => (
        <button
          key={tab.key}
          onClick={() => onChange(tab.key)}
          className={[
            "px-4 py-2 font-display font-bold uppercase text-xs tracking-wider transition-colors flex items-center gap-2",
            i > 0 ? "border-l-2 border-border-brut" : "",
            active === tab.key
              ? "bg-accent-yellow text-bg-base"
              : "bg-bg-card text-text-muted hover:text-text-primary",
          ].join(" ")}
        >
          {tab.label}
          {tab.badge !== undefined && tab.badge > 0 && (
            <span className="bg-accent-red text-white font-mono text-[10px] px-1 min-w-[18px] text-center">
              {tab.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}