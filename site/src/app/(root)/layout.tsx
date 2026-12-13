import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Index Lens",
};

/** Bare layout for the language redirect at "/". */
export default function RootRedirectLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body>{children}</body>
    </html>
  );
}
