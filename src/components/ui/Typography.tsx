import type { HTMLAttributes, ReactNode } from "react";

interface HeadingProps extends HTMLAttributes<HTMLHeadingElement> {
  as?: "h1" | "h2" | "h3" | "h4";
  size?: "hero" | "h2" | "h3" | "h4";
  children: ReactNode;
}

const headingSizes = {
  hero: "font-[family-name:var(--font-display)] text-[clamp(2.35rem,4.4vw,3.85rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--text-primary)]",
  h2: "font-[family-name:var(--font-display)] text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-[1.15] tracking-[-0.025em] text-[var(--text-primary)]",
  h3: "font-[family-name:var(--font-display)] text-[clamp(1.25rem,2vw,1.5rem)] font-semibold leading-[1.25] tracking-[-0.015em] text-[var(--text-primary)]",
  h4: "font-[family-name:var(--font-display)] text-lg font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--text-primary)]",
};

export function Heading({
  as: Tag = "h2",
  size = "h2",
  className = "",
  children,
  ...props
}: HeadingProps) {
  return (
    <Tag className={`${headingSizes[size]} ${className}`.trim()} {...props}>
      {children}
    </Tag>
  );
}

interface TextProps extends HTMLAttributes<HTMLParagraphElement> {
  tone?: "primary" | "secondary" | "muted";
  size?: "lg" | "base" | "sm";
  children: ReactNode;
}

const textTones = {
  primary: "text-[var(--text-primary)]",
  secondary: "text-[var(--text-secondary)]",
  muted: "text-[var(--text-muted)]",
};

const textSizes = {
  lg: "text-base sm:text-lg leading-[1.65]",
  base: "text-sm sm:text-base leading-[1.6]",
  sm: "text-xs sm:text-sm leading-[1.5]",
};

export function Text({
  tone = "muted",
  size = "base",
  className = "",
  children,
  ...props
}: TextProps) {
  return (
    <p className={`${textTones[tone]} ${textSizes[size]} ${className}`.trim()} {...props}>
      {children}
    </p>
  );
}

interface OverlineProps extends HTMLAttributes<HTMLSpanElement> {
  children: ReactNode;
}

export function Overline({ className = "", children, ...props }: OverlineProps) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border border-[rgba(34,211,238,0.28)] bg-[rgba(34,211,238,0.08)] px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-xs font-medium tracking-[0.06em] uppercase text-[#22D3EE] ${className}`.trim()}
      {...props}
    >
      {children}
    </span>
  );
}
