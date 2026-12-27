import { afterEach, describe, expect, it, vi } from "vitest";
import { isProductionDeploy } from "@/lib/deploy-env";

describe("isProductionDeploy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("recognizes a Vercel production deployment", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("DEPLOY_ENV", "");

    expect(isProductionDeploy()).toBe(true);
  });

  it("recognizes a non-Vercel production deployment", () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("DEPLOY_ENV", "production");

    expect(isProductionDeploy()).toBe(true);
  });

  it("stays quiet for preview and local environments", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("DEPLOY_ENV", "development");

    expect(isProductionDeploy()).toBe(false);
  });

  it("requires the exact production value", () => {
    vi.stubEnv("VERCEL_ENV", "Production");
    vi.stubEnv("DEPLOY_ENV", " production ");

    expect(isProductionDeploy()).toBe(false);
  });
});
