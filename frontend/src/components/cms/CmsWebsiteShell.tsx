"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useGetWebsiteQuery } from "@/features/cms/cmsApi";
import { hasModuleAccess } from "@/lib/permissions";

const SECTIONS = [
  { label: "Site Settings", segment: "settings" },
  { label: "Products", segment: "products" },
  { label: "Categories", segment: "categories" },
  { label: "Blogs", segment: "blogs" },
  { label: "Page SEO", segment: "pages" },
  { label: "Social, Contact & Mailboxes", segment: "contacts" },
];

export function CmsWebsiteShell({
  websiteId,
  children,
}: {
  websiteId: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const { data: me } = useGetMeQuery();
  const { data: website } = useGetWebsiteQuery(websiteId);

  if (me && !hasModuleAccess(me, "CMS")) {
    return (
      <AccessDenied description="CMS screens require a CMS admin grant or Super-admin role." />
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          href="/cms/websites"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          All websites
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">
          {website ? `${website.title} (${website.domain})` : "Website Management"}
        </h1>
      </div>

      <nav
        aria-label="Website CMS sections"
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-3"
      >
        {SECTIONS.map((sec) => {
          const href = `/cms/websites/${websiteId}/${sec.segment}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={sec.segment}
              href={href}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-blue-700 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {sec.label}
            </Link>
          );
        })}
      </nav>

      <div>{children}</div>
    </div>
  );
}
