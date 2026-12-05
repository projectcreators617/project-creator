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
    expect(onboardingSteps(complete)[0]?.status).toBe("done");
    expect(onboardingSteps(base)[0]?.status).toBe("current");
  });
});
