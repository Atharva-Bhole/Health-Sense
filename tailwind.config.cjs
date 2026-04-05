/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["Poppins", "sans-serif"],
        body: ["Manrope", "sans-serif"]
      },
      colors: {
        base: "#06131c",
        panel: "#0b1f2b",
        accent: "#17c3b2",
        pulse: "#ff4d6d"
      },
      keyframes: {
        pulseSoft: {
          "0%, 100%": { opacity: "0.45", transform: "scale(1)" },
          "50%": { opacity: "0.95", transform: "scale(1.12)" }
        },
        riseIn: {
          "0%": { opacity: "0", transform: "translateY(14px)" },
          "100%": { opacity: "1", transform: "translateY(0)" }
        }
      },
      animation: {
        pulseSoft: "pulseSoft 2.2s ease-in-out infinite",
        riseIn: "riseIn 0.55s ease forwards"
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(23,195,178,0.35), 0 18px 40px rgba(4,12,18,0.45)"
      }
    }
  },
  plugins: []
};
