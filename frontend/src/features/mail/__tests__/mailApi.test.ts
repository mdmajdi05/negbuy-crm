import { describe, expect, it } from "vitest";
import {
  useDeleteMailDomainDnsMutation,
  useStartMailInboundTestMutation,
  useStartMailOutboundTestMutation,
  useStartMailReplyTestMutation,
  useSyncMailboxesWithCrmMutation,
  useUpdateMailMailboxMutation,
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
});
