import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = { title: "WarungKu • Inventaris" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
