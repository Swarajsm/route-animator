import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Route Animator",
  description: "Animate routes between any two locations on earth",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
