import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#EE4D2D",
          hover: "#D73211",
        },
      },
    },
  },
  plugins: [],
};

export default config;
