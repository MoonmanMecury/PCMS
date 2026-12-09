import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ui/Toast";

export const metadata: Metadata = {
  title: "Platinum Courier Management System",
  description: "Enterprise branch courier intake, custody and dispatch platform",
  manifest: "/manifest.json",
  icons: {
    icon: "/icons/icon.svg",
    apple: "/icons/icon.svg"
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Platinum CMS"
  }
};

export const viewport: Viewport = {
  themeColor: "#F4F6FF",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full" data-theme="light">
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
      </head>
      <body className="min-h-full flex flex-col bg-bg-primary text-text-primary antialiased font-sans">
        <ToastProvider>
          {children}
          <script
            dangerouslySetInnerHTML={{
              __html: `
                if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
                  window.addEventListener('load', function() {
                    if (${process.env.NODE_ENV === 'development'}) {
                      navigator.serviceWorker.getRegistration('/').then(async function(reg) {
                        if (reg?.active?.scriptURL !== location.origin + '/sw.js') return;
                        if (await reg.unregister()) {
                          const keys = await caches.keys();
                          await Promise.all(keys.filter(key => key.startsWith('pcms-pwa-')).map(key => caches.delete(key)));
                          if (navigator.serviceWorker.controller) location.reload();
                        }
                      }).catch(console.error);
                      return;
                    }
                    navigator.serviceWorker.register('/sw.js').then(
                      function(reg) {
                        console.log('PCMS PWA ServiceWorker registered:', reg.scope);
                      },
                      function(err) {
                        console.log('PCMS PWA ServiceWorker registration failed:', err);
                      }
                    );
                  });
                }
              `,
            }}
          />
        </ToastProvider>
      </body>
    </html>
  );
}
