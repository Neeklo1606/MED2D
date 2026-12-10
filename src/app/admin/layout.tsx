import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Админка MEDFORM", template: "%s · Админка MEDFORM" },
  robots: { index: false, follow: false },
};

export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return <div className="min-h-svh bg-bg text-ink" data-admin>{children}</div>;
}
