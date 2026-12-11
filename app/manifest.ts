import type { MetadataRoute } from 'next';

// Lets the board be added to a phone's home screen and open full-screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Command Board',
    short_name: 'Command Board',
    description: 'One queue across every entity',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#101828',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
