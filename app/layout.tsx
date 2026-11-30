import type { Metadata, Viewport } from "next";
import "./styles.css";
export const metadata: Metadata = {
  title: "Choice TV",
  icons: "/images/logo.png",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
