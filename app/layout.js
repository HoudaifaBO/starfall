import "./globals.css";

export const metadata = {
  title: "STARFALL — Mobile Arcade",
  description: "Touch-first solo arcade survival game built with Next.js and React.",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
