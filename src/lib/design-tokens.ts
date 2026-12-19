export const designTokens = {
  colors: {
    brand: {
      primary: "#22D3EE",
      primaryHover: "#06B6D4",
      primaryMuted: "rgba(34, 211, 238, 0.14)",
      secondary: "#F8FAFC",
      accentEmerald: "#34D399",
    },
    background: {
      canvas: "#060B16",
      elevated: "#0B1222",
      surface: "#101A2E",
      showcase: "#050A14",
    },
    text: {
      primary: "#F8FAFC",
      secondary: "#CBD5E1",
      muted: "#94A3B8",
      subtle: "#64748B",
      inverse: "#060B16",
    },
    border: {
      subtle: "rgba(148, 163, 184, 0.14)",
      default: "rgba(148, 163, 184, 0.24)",
      glow: "rgba(34, 211, 238, 0.38)",
    },
  },
  typography: {
    fonts: {
      display: "var(--font-display)",
      sans: "var(--font-sans)",
      mono: "var(--font-mono)",
    },
    scale: {
      hero: "clamp(2.35rem, 4.4vw, 3.85rem)",
      h2: "clamp(1.75rem, 3vw, 2.5rem)",
      h3: "clamp(1.25rem, 2vw, 1.5rem)",
      bodyLg: "1.125rem",
      body: "1rem",
      small: "0.875rem",
      caption: "0.75rem",
    },
  },
  spacing: {
    containerMax: "1280px",
    sectionY: "clamp(4rem, 7vw, 6.5rem)",
    gutterX: "clamp(1.25rem, 4vw, 3rem)",
  },
  radii: {
    sm: "0.5rem",
    md: "0.75rem",
    lg: "1rem",
    xl: "1.5rem",
    pill: "9999px",
  },
  shadows: {
    card: "0 20px 50px -12px rgba(2, 6, 23, 0.75)",
    glowCyan: "0 0 28px rgba(34, 211, 238, 0.22)",
    glowCyanStrong: "0 0 36px rgba(34, 211, 238, 0.35)",
    buttonPrimary: "0 8px 24px -4px rgba(34, 211, 238, 0.32)",
  },
} as const;

export type DesignTokens = typeof designTokens;
