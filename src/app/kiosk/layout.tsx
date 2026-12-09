import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "LED Kiosk",
  description: "Fullscreen kiosk playback",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#000000",
};

export default function KioskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="kiosk-layout">{children}</div>;
}
