import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AuthProvider, ToastProvider } from '@/lib/hooks';
import { DemoBanner } from '@/components/demo-banner';

export const metadata: Metadata = {
  title: { default: 'GAMBER – Membership Shopping & Services Marketplace', template: '%s · GAMBER' },
  description: 'Shop, save and enjoy member discounts at verified businesses, hospitals and hotels in Garowe, Mogadishu and Nairobi.',
  icons: { icon: '/icon.svg', apple: '/icon.svg' },
  manifest: '/manifest.webmanifest',
};
export const viewport: Viewport = { themeColor: '#6B3A1E', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('gamber-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}` }} />
      </head>
      <body>
        <DemoBanner />
        <AuthProvider>
          <ToastProvider>{children}</ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
