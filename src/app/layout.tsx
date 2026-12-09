import React from 'react';
import type { Metadata, Viewport } from 'next';
import { DM_Sans } from 'next/font/google';
import { AuthGuard } from '@/components/AuthGuard';
import { OrderNotificationProvider } from '@/components/OrderNotificationToast';
import { BookingReminderProvider } from '@/components/BookingReminderToast';
import { ThemeProvider, ThemedToaster } from '@/components/ThemeProvider';
import { themeInitScript } from '@/lib/theme';
import '../styles/tailwind.css';

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'NAKNAK POS',
  description: 'Real-time floor management, ordering, payments, and shift reconciliation for NAKNAK POS.',
  icons: {
    icon: [{ url: '/favicon.ico', type: 'image/x-icon' }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={dmSans.variable} suppressHydrationWarning>
      <body
        className={`${dmSans.className} bg-background text-foreground antialiased`}
        suppressHydrationWarning
      >
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <ThemeProvider>
          <OrderNotificationProvider>
            <BookingReminderProvider>
              <AuthGuard>{children}</AuthGuard>
            </BookingReminderProvider>
          </OrderNotificationProvider>
          <ThemedToaster />
        </ThemeProvider>
      </body>
    </html>
  );
}