import './globals.css';
import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Mail Console | CRM Preview', description: 'Mail server administration and mailbox preview' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
