import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `VITE_BASE` lets the same source deploy under a sub-path (e.g. /life-os/)
// while the Android build keeps working from the bundled root.
const base = process.env.VITE_BASE || '/';

export default defineConfig({
  base,
  plugins: [react()],
  define: {
    __LIFE_OS_BASE__: JSON.stringify(base),
    __LIFE_OS_SERVER__: JSON.stringify(process.env.VITE_SERVER_URL || ''),
  },
});
