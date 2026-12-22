import type { MetadataRoute } from 'next';
import { APP_VERSION } from '@/lib/constants';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'SAP GLAZING',
    short_name: 'SAP GLAZING',
    description: `Simple, secure office attendance tracking for SAP GLAZING (${APP_VERSION}).`,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F7F8FA',
    theme_color: '#2563EB',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
