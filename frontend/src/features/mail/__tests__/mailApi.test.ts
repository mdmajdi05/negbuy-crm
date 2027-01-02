import { describe, expect, it } from "vitest";
import {
  useDeleteMailDomainDnsMutation,
  useDeleteMailSesAwsCredentialsMutation,
  useDisableMailDomainSesMutation,
  useEnableMailDomainSesMutation,
  useGetMailDomainRoutingQuery,
  useGetMailDomainSesQuery,
  useGetMailSesSettingsQuery,
  useSaveMailSesAwsCredentialsMutation,
  useSaveMailSesSettingsMutation,
  useSetupMailDomainSesMutation,
  useStartMailInboundTestMutation,
  useStartMailOutboundTestMutation,
  useStartMailReplyTestMutation,
  useSyncMailboxesWithCrmMutation,
  useTestMailSesAwsCredentialsMutation,
  useTestMailSesConnectionMutation,
  useUpdateMailMailboxMutation,
  useVerifyMailDomainSesMutation,
} from "../mailApi";

describe("mailApi hooks", () => {
  it("exports hooks for DNS deletion, mailbox sync, edit display name, and reply test", () => {
    expect(typeof useDeleteMailDomainDnsMutation).toBe("function");
    expect(typeof useSyncMailboxesWithCrmMutation).toBe("function");
    expect(typeof useUpdateMailMailboxMutation).toBe("function");
    expect(typeof useStartMailInboundTestMutation).toBe("function");
    expect(typeof useStartMailOutboundTestMutation).toBe("function");
    expect(typeof useStartMailReplyTestMutation).toBe("function");
  });

  it("exports hooks for centralized Amazon SES settings and domain-wise routing", () => {
    expect(typeof useGetMailSesSettingsQuery).toBe("function");
    expect(typeof useSaveMailSesSettingsMutation).toBe("function");
    expect(typeof useTestMailSesConnectionMutation).toBe("function");
    expect(typeof useSaveMailSesAwsCredentialsMutation).toBe("function");
    expect(typeof useTestMailSesAwsCredentialsMutation).toBe("function");
    expect(typeof useDeleteMailSesAwsCredentialsMutation).toBe("function");
    expect(typeof useGetMailDomainSesQuery).toBe("function");
    expect(typeof useGetMailDomainRoutingQuery).toBe("function");
    expect(typeof useSetupMailDomainSesMutation).toBe("function");
    expect(typeof useVerifyMailDomainSesMutation).toBe("function");
    expect(typeof useEnableMailDomainSesMutation).toBe("function");
    expect(typeof useDisableMailDomainSesMutation).toBe("function");
  });
});
