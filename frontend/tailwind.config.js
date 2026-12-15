/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#f7f4ee",
        surface: "#fdfbf7",
        raised: "#efe9df",
        ink: "#1f1b16",
        secondary: "#575046",
        muted: "#6e665c",
        hairline: "rgba(31, 27, 22, 0.09)",
        "hairline-strong": "rgba(31, 27, 22, 0.18)",
        pine: {
          DEFAULT: "#1c4538",
          hover: "#16372d",
          soft: "#e8f0ed",
        },
        positive: {
          DEFAULT: "#1f6f4a",
          soft: "#eaf3ee",
        },
        caution: {
          DEFAULT: "#9a5b13",
          soft: "#f8efe2",
        },
        danger: {
          DEFAULT: "#b42318",
          soft: "#fbeae8",
        },
      },
      fontFamily: {
        sans: [
          "Instrument Sans",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "sans-serif",
        ],
        display: ["Newsreader", "Georgia", "Cambria", "serif"],
        mono: ["IBM Plex Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(31, 27, 22, 0.05)",
        modal: "0 12px 32px rgba(31, 27, 22, 0.12)",
      },
      transitionTimingFunction: {
        archival: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      animation: {
        "fade-up": "fade-up 360ms cubic-bezier(0.22, 1, 0.36, 1) both",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
    },
  },
  plugins: [],
};
