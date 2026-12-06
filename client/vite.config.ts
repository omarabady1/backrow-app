import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The app talks to the room server directly (VITE_SERVER_ORIGIN, or the live one), so no proxy.
export default defineConfig({
  plugins: [react()],
});
