import { redirect } from "next/navigation";

export default function MailInboxRedirectPage() {
  redirect("/crm/emails");
}
