interface BrandLogoProps {
  /** Tamanho do símbolo em px (padrão 26). */
  size?: number;
  /** Esconde o texto "Finanças" em telas muito estreitas quando compacto. */
  compact?: boolean;
}

/**
 * Símbolo B2 ("L Recortado") + wordmark Lupa Finanças.
 * No tema escuro o L recebe o destaque amarelo (#F5D800);
 * no tema claro/papel ambos usam tinta #111111 sobre o papel #F4F1EA.
 */
export function BrandLogo({ size = 26, compact = false }: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 256 256"
        role="img"
        aria-label="Lupa Finanças"
        className="shrink-0"
      >
        <path
          d="M24 36 H40 V184 H144 V200 H24 Z"
          className="fill-accent-yellow [[data-theme=light]_&]:fill-text-primary"
        />
        <path
          fillRule="evenodd"
          d="M52 36 H184 V136 L232 184 L196 220 L148 172 H52 Z M118 68 A36 36 0 1 0 118.01 68 Z"
          className="fill-text-primary"
        />
      </svg>
      <span className="font-display font-bold uppercase tracking-tight leading-none flex items-baseline gap-1">
        <span className="text-sm md:text-base text-text-primary">Lupa</span>
        <span
          className={[
            "text-xs md:text-sm font-semibold text-text-muted",
            compact ? "hidden sm:inline" : "",
          ].join(" ")}
        >
          Finanças
        </span>
      </span>
    </span>
  );
}
