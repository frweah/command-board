import './globals.css';

export const metadata = {
  title: 'Command Board', description: 'One queue across every entity',
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Command Board', statusBarStyle: 'default' as const },
};
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#101828' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang='en'>
      <body>{children}</body>
    </html>
  );
}
