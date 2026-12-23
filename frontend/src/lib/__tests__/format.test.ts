import { describe, expect, it } from "vitest";
import { formatBytes, interpolateTemplate, slugify } from "../format";

describe("format utilities", () => {
  it("interpolates template variables and preserves unresolved placeholders", () => {
    const out = interpolateTemplate("Hello {{contactName}}, part {{partNumber}} ({{nsn}})", {
      contactName: "Sam",
      partNumber: "PN-101",
    });
    expect(out).toBe("Hello Sam, part PN-101 ({{nsn}})");
  });

  it("formats byte sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
  });

  it("slugifies strings consistently", () => {
    expect(slugify("Aerospace Valves & Seals!")).toBe("aerospace-valves-seals");
  });
});
