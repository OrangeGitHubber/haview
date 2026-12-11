import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
const t = 'http://127.0.0.1:5180';
export default defineConfig({
  root: '/home/werner/repos/haview',
  plugins: [preact()],
  server: { port: 5181, proxy: { '/config': t, '/unifi': t, '/plex': t, '/campus': t, '/version': t, '/ha': { target: t, ws: true } } },
});
