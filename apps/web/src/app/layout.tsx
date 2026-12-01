import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { AuthProvider } from '@/lib/session';
import AppBackground from '@/components/AppBackground';

export const metadata: Metadata = {
  title: 'Our Space',
  description: 'A social community and private, end-to-end encrypted space for two.',
  icons: { icon: '/brand-mark.svg', shortcut: '/brand-mark.svg' },
  manifest: '/site.webmanifest',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><AppBackground /><AuthProvider>{children}</AuthProvider></body>
    </html>
  );
}
