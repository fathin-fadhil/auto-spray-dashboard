import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/providers/theme-provider";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta-sans",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "AutoSprayer SCADA — Dashboard Kendali & Pemantauan",
  description:
    "Sistem HMI/SCADA berbasis web untuk pemantauan dan kendali penyemprot pestisida otomatis ESP32.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("autosprayer-theme");var m=document.querySelector('meta[name="color-scheme"]');if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);if(m)m.content=t;}else{document.documentElement.removeAttribute("data-theme");if(m)m.content="light dark";}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh flex flex-col bg-background text-foreground">
        <ThemeProvider>
          {children}
          <Toaster richColors position="top-right" closeButton />
        </ThemeProvider>
      </body>
    </html>
  );
}
