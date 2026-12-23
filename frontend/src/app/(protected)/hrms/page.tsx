import { Briefcase } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export default function HrmsComingSoonPage() {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <Card className="p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
          <Briefcase className="h-7 w-7" />
        </div>
        <div className="mt-4">
          <Badge variant="info">Coming soon</Badge>
        </div>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">HRMS Module</h1>
        <p className="mt-2 text-sm text-slate-600">
          Human Resource Management (employee directory, attendance, leave management, and payroll)
          is scheduled after Phase 1 (CRM and CMS).
        </p>
        <div className="mt-6">
          <Link href="/">
            <Button variant="outline">Back to Module Catalog</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
