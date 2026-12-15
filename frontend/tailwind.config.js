/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        pine: {
          50: "#f0f7f3",
          100: "#dcebe2",
          200: "#bbd7c8",
          300: "#8fbba6",
          400: "#5f9a80",
          500: "#3f7d64",
          600: "#2e634f",
          700: "#265041",
          800: "#204036",
          900: "#1b352d",
          950: "#0d1f1a",
        },
        paper: "#fbfaf6",
        ink: "#14201b",
        amber: {
          400: "#f5b942",
          500: "#eda927",
          600: "#d48a12",
        },
      },
      fontFamily: {
        sans: [
          "Plus Jakarta Sans",
          "Plus Jakarta Sans Fallback",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "sans-serif",
        ],
        display: ["Fraunces", "Fraunces Fallback", "Georgia", "Cambria", "serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(20, 32, 27, 0.05), 0 12px 32px -14px rgba(20, 32, 27, 0.16)",
        lift: "0 24px 60px -24px rgba(20, 32, 27, 0.34)",
        "sticky-r": "6px 0 14px -8px rgba(20, 32, 27, 0.18)",
      },
      backgroundImage: {
        "grid-paper":
          "linear-gradient(to right, rgba(20,32,27,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(20,32,27,0.045) 1px, transparent 1px)",
      },
      animation: {
        "modal-in": "modal-in 0.2s cubic-bezier(0.23, 1, 0.32, 1) both",
        "backdrop-in": "backdrop-in 0.18s cubic-bezier(0.23, 1, 0.32, 1) both",
        "toast-in": "toast-in 0.22s cubic-bezier(0.23, 1, 0.32, 1) both",
      },
      keyframes: {
        "modal-in": {
          "0%": { opacity: "0", transform: "translateY(8px) scale(0.96)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "backdrop-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "toast-in": {
          "0%": { opacity: "0", transform: "translateY(6px) scale(0.96)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
      },
    },
  },
  plugins: [],
};
