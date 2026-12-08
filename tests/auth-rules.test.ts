import { describe, expect, it } from "vitest";
import {
  isBlockedAuthPath,
  normalizeUsername,
  synthesizeUserEmail,
} from "@/lib/auth-helpers";

describe("Auth rules and username helpers", () => {
  it("synthesizes deterministic non-routable internal email from username", () => {
    expect(synthesizeUserEmail("Operator_1")).toBe("operator_1@sprayer.local");
    expect(synthesizeUserEmail("  Admin.SCADA  ")).toBe(
      "admin.scada@sprayer.local"
    );
  });

  it("validates and normalizes usernames cleanly", () => {
    expect(normalizeUsername("  Op_01 ")).toBe("op_01");
  });

  it("blocks all public sign-up paths while allowing sign-in and admin routes", () => {
    expect(isBlockedAuthPath("/sign-up")).toBe(true);
    expect(isBlockedAuthPath("/sign-up/email")).toBe(true);
    expect(isBlockedAuthPath("/sign-up/username")).toBe(true);
    expect(isBlockedAuthPath("/sign-in/username")).toBe(false);
    expect(isBlockedAuthPath("/sign-out")).toBe(false);
    expect(isBlockedAuthPath("/admin/create-user")).toBe(false);
    expect(isBlockedAuthPath("/get-session")).toBe(false);
  });
});
