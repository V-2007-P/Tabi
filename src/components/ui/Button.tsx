import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

interface BaseButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
  className?: string;
}

type ButtonAsButton = BaseButtonProps &
  ButtonHTMLAttributes<HTMLButtonElement> & {
    href?: undefined;
  };

type ButtonAsLink = BaseButtonProps &
  AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
  };

export type ButtonProps = ButtonAsButton | ButtonAsLink;

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-[#22D3EE] text-[#060B16] font-semibold shadow-[0_8px_24px_-4px_rgba(34,211,238,0.32)] hover:bg-[#38BDF8] hover:shadow-[0_10px_28px_-4px_rgba(34,211,238,0.45)] active:scale-[0.98]",
  secondary:
    "bg-[#101A2E] text-[#F8FAFC] font-medium border border-[rgba(148,163,184,0.24)] hover:border-[rgba(34,211,238,0.45)] hover:bg-[#14223B] active:scale-[0.98]",
  ghost:
    "bg-transparent text-[#CBD5E1] font-medium hover:text-[#F8FAFC] hover:bg-[rgba(148,163,184,0.08)]",
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: "h-9 px-4 text-sm rounded-[var(--radius-sm)] gap-1.5",
  md: "h-11 px-5 text-sm sm:text-[15px] rounded-[var(--radius-md)] gap-2",
  lg: "h-12 px-6 text-[15px] sm:text-base rounded-[var(--radius-md)] gap-2.5",
};

const baseClasses =
  "inline-flex items-center justify-center whitespace-nowrap transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060B16] disabled:opacity-50 disabled:pointer-events-none cursor-pointer";

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonProps) {
  const classes = `${baseClasses} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`.trim();

  if ("href" in props && props.href !== undefined) {
    const { href, ...linkProps } = props;
    return (
      <Link href={href} className={classes} {...linkProps}>
        {children}
      </Link>
    );
  }

  return (
    <button className={classes} {...(props as ButtonHTMLAttributes<HTMLButtonElement>)}>
      {children}
    </button>
  );
}
