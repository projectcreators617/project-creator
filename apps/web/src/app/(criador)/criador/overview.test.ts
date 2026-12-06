import { describe, expect, it } from "vitest";
import type { OwnCreatorProfile } from "@pc/contracts";
import { isProfileComplete, onboardingSteps } from "./overview";

const base: OwnCreatorProfile = {
  handle: "ana",
  publicName: "Ana",
  bio: null,
  links: [],
  categorySlugs: [],
  showSubscriberCount: false,
  status: "ONBOARDING",
  kycApproved: false,
  avatar: null,
  cover: null,
};

describe("onboarding do criador", () => {
  it("perfil só fica completo com foto, bio e categoria", () => {
    expect(isProfileComplete(base)).toBe(false);
    expect(isProfileComplete({ ...base, bio: "Oi", categorySlugs: ["musica"] })).toBe(false);
    const complete = {
      ...base,
      bio: "Oi",
      categorySlugs: ["musica"],
      avatar: { id: "01a24842-e479-752a-ab9d-7c7cd5cbad7d", url: "/x.webp" },
    };
    expect(isProfileComplete(complete)).toBe(true);
    const steps = (profile: OwnCreatorProfile, hasPlan: boolean, hasPublished: boolean) =>
      onboardingSteps(profile, { hasPlan, hasPublished }).map((step) => step.status);
    expect(steps(complete, false, false)).toEqual(["done", "current", "todo", "todo"]);
    expect(steps({ ...complete, kycApproved: true }, false, false)).toEqual([
      "done",
      "done",
      "current",
      "todo",
    ]);
    expect(steps({ ...complete, kycApproved: true }, true, false)).toEqual([
      "done",
      "done",
      "done",
      "current",
    ]);
    expect(steps(base, false, false)).toEqual(["current", "todo", "todo", "todo"]);
    expect(steps(base, false, true)).toEqual(["current", "todo", "todo", "done"]);
  });
});
