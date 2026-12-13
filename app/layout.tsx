import type React from "react"
import "@/app/globals.css"
import { Toaster } from "@/components/ui/toaster"
import { ThemeProvider } from "@/components/theme-provider"
import type { Metadata } from "next"
import { Fraunces, Nunito } from "next/font/google"

const appFont = Nunito({ subsets: ["latin"], variable: "--font-app", display: "swap" })
const headingFont = Fraunces({ subsets: ["latin"], axes: ["SOFT", "WONK", "opsz"], variable: "--font-heading", display: "swap" })

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${appFont.variable} ${headingFont.variable}`}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}

export const metadata: Metadata = {
  generator: 'v0.dev',
  icons: { icon: '/icon.png' }
};
