import type { ReactNode } from "react";
import { CmsWebsiteShell } from "@/components/cms/CmsWebsiteShell";

export default async function WebsiteSectionLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CmsWebsiteShell websiteId={id}>{children}</CmsWebsiteShell>;
}
