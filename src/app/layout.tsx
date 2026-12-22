import type { Metadata, Viewport } from 'next';
import { PwaRegister } from '@/components/PwaInstaller';
import { SplashScreen } from '@/components/SplashScreen';
import './globals.css';

export const metadata: Metadata = {
  title: 'SAP GLAZING',
  description: 'Simple, secure office attendance tracking for SAP GLAZING.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'SAP GLAZING',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2563EB',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-app-bg text-app-text antialiased">
        <PwaRegister />
        <SplashScreen />
        {children}
      </body>
    </html>
  );
}
