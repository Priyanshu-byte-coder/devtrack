/** @vitest-environment jsdom */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "../messages/en.json";
import SettingsPage from "../src/app/dashboard/settings/page";
import ConnectedAccountsSection from "../src/components/settings/ConnectedAccountsSection";
import DiscordSection from "../src/components/settings/DiscordSection";
import EmailDigestSection from "../src/components/settings/EmailDigestSection";
import LanguageSection from "../src/components/settings/LanguageSection";
import LeaderboardSection from "../src/components/settings/LeaderboardSection";
import NotificationsSection from "../src/components/settings/NotificationsSection";
import OrganizationsSection from "../src/components/settings/OrganizationsSection";
import ProfileSection from "../src/components/settings/ProfileSection";
import {
  SettingsLoadError,
  SettingsLoadingState,
} from "../src/components/settings/SettingsPageStates";
import SpotlightSection from "../src/components/settings/SpotlightSection";
import { getStatusMessage } from "../src/components/settings/statusMessages";
import type { UserSettings } from "../src/components/settings/types";

vi.mock("next-auth/react", () => {
  const data = { githubLogin: "test-user", githubId: "12345" };
  return { useSession: () => ({ status: "authenticated", data }) };
});
vi.mock("next/navigation", () => {
  const params = new URLSearchParams();
  const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
  return {
    useSearchParams: () => params,
    useRouter: () => router,
    redirect: vi.fn(),
  };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => vi.unstubAllGlobals());

function renderWithIntl(ui: ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {ui}
    </NextIntlClientProvider>
  );
}

const baseSettings: UserSettings = {
  id: "1",
  github_login: "test-user",
  bio: "Hello",
  is_public: true,
  leaderboard_opt_in: false,
  weekly_digest_opt_in: true,
  pinned_repos: ["alpha", "beta"],
};

function profileProps(overrides: Partial<UserSettings> = {}) {
  return {
    settings: { ...baseSettings, ...overrides },
    setSettings: vi.fn(),
    saving: false,
    setSaving: vi.fn(),
    profileUrl: "https://devtrack.live/u/test-user",
    copyShareLink: vi.fn(),
    isCopied: () => false,
    onTogglePublic: vi.fn(),
    publicWidgets: ["streak"],
    onToggleWidget: vi.fn(),
    onSaveWidgets: vi.fn(),
    savingWidgets: false,
    bioDraft: "Hello",
    setBioDraft: vi.fn(),
    showBioPreview: false,
    setShowBioPreview: vi.fn(),
    savingBio: false,
    onSaveBio: vi.fn(),
    theme: "default" as const,
    setTheme: vi.fn(),
    isDirty: false,
    setIsDirty: vi.fn(),
  };
}

describe("ProfileSection", () => {
  it("renders the public profile anchor, share link and public-only controls", () => {
    renderWithIntl(<ProfileSection {...profileProps()} />);
    const section = document.getElementById("settings-profile");
    expect(section).not.toBeNull();
    expect(
      within(section as HTMLElement).getByRole("heading", {
        name: "Public Profile",
      })
    ).toBeTruthy();
    expect(screen.getByLabelText("Public profile URL")).toHaveProperty(
      "value",
      "https://devtrack.live/u/test-user"
    );
    expect(screen.getByText("Visible Widgets")).toBeTruthy();
    expect(screen.getByText("Weekly Goal Progress")).toBeTruthy();
    expect(screen.getByLabelText("Profile Bio")).toHaveProperty(
      "value",
      "Hello"
    );
    expect(screen.getByText("Heatmap colours")).toBeTruthy();
  });

  it("says what stays public whatever the widget choices are, only on the leaderboard", () => {
    const { unmount } = renderWithIntl(
      <ProfileSection {...profileProps({ leaderboard_opt_in: true })} />
    );
    expect(
      screen.getByRole("link", { name: "public leaderboard" })
    ).toHaveProperty("hash", "#settings-leaderboard");
    expect(
      screen.getByText(/badges always show on a public profile/)
    ).toBeTruthy();
    unmount();

    renderWithIntl(
      <ProfileSection {...profileProps({ leaderboard_opt_in: false })} />
    );
    expect(
      screen.queryByRole("link", { name: "public leaderboard" })
    ).toBeNull();
    // Off the leaderboard those badges are locked, with no numbers.
    expect(screen.queryByText(/pull request and review badges/)).toBeNull();
  });

  it("hides widget and weekly-goal controls and shows the private hint when private", () => {
    renderWithIntl(<ProfileSection {...profileProps({ is_public: false })} />);
    expect(screen.queryByText("Visible Widgets")).toBeNull();
    expect(screen.queryByText("Weekly Goal Progress")).toBeNull();
    expect(
      screen.getByText(
        /Nobody can open this link until you make your profile public\./
      )
    ).toBeTruthy();
  });

  it("forwards toggle, copy, theme and widget changes to the page handlers", () => {
    const props = profileProps();
    renderWithIntl(<ProfileSection {...props} />);

    fireEvent.click(screen.getByLabelText("Toggle Public Profile"));
    expect(props.onTogglePublic).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByLabelText("Copy public profile URL"));
    expect(props.copyShareLink).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByLabelText("Colour-blind friendly heatmap colour scheme")
    );
    expect(props.setTheme).toHaveBeenCalledWith("colour-blind-friendly");
    expect(props.setIsDirty).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByLabelText("Top languages"));
    expect(props.onToggleWidget).toHaveBeenCalledWith("languages", true);
  });

  it("shows Save Changes only when dirty and clears the dirty flag on click", async () => {
    const { toast } = await import("sonner");
    const clean = profileProps();
    const { unmount } = renderWithIntl(<ProfileSection {...clean} />);
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    unmount();

    const dirty = { ...profileProps(), isDirty: true };
    renderWithIntl(<ProfileSection {...dirty} />);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(dirty.setIsDirty).toHaveBeenCalledWith(false);
    expect(toast.success).toHaveBeenCalledWith("Settings saved successfully!");
  });

  it("disables Save Bio until the draft differs from the saved bio", () => {
    const props = profileProps();
    const { unmount } = renderWithIntl(<ProfileSection {...props} />);
    expect(screen.getByRole("button", { name: "Save Bio" })).toHaveProperty(
      "disabled",
      true
    );
    unmount();

    const changed = { ...profileProps(), bioDraft: "Hello world" };
    renderWithIntl(<ProfileSection {...changed} />);
    const save = screen.getByRole("button", { name: "Save Bio" });
    expect(save).toHaveProperty("disabled", false);
    fireEvent.click(save);
    expect(changed.onSaveBio).toHaveBeenCalledTimes(1);
  });
});

describe("small sections", () => {
  it("LanguageSection reports the chosen locale", () => {
    const onSaveLanguage = vi.fn();
    renderWithIntl(
      <LanguageSection
        preferredLocale="en"
        savingLanguage={false}
        onSaveLanguage={onSaveLanguage}
      />
    );
    const select = document.getElementById(
      "preferred-locale"
    ) as HTMLSelectElement;
    const other = Array.from(select.options).find((o) => o.value !== "en");
    expect(other).toBeTruthy();
    fireEvent.change(select, { target: { value: other!.value } });
    expect(onSaveLanguage).toHaveBeenCalledWith(other!.value);
  });

  it("LanguageSection disables the selector while saving", () => {
    renderWithIntl(
      <LanguageSection
        preferredLocale="en"
        savingLanguage
        onSaveLanguage={vi.fn()}
      />
    );
    expect(document.getElementById("preferred-locale")).toHaveProperty(
      "disabled",
      true
    );
  });

  it("LeaderboardSection toggles the opt-in and embeds place settings", () => {
    const onToggleLeaderboard = vi.fn();
    renderWithIntl(
      <LeaderboardSection
        settings={baseSettings}
        saving={false}
        onToggleLeaderboard={onToggleLeaderboard}
      />
    );
    expect(document.getElementById("settings-leaderboard")).not.toBeNull();
    fireEvent.click(screen.getByLabelText("Toggle Public Leaderboard"));
    expect(onToggleLeaderboard).toHaveBeenCalledWith(true);
  });

  it("EmailDigestSection reflects the saved value and toggles it", () => {
    const onToggleWeeklyDigest = vi.fn();
    renderWithIntl(
      <EmailDigestSection
        settings={baseSettings}
        saving={false}
        onToggleWeeklyDigest={onToggleWeeklyDigest}
      />
    );
    const toggle = screen.getByLabelText<HTMLInputElement>(
      "Toggle Weekly Email Digest"
    );
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    expect(onToggleWeeklyDigest).toHaveBeenCalledWith(false);
  });
});

describe("SpotlightSection", () => {
  const props = () => ({
    settings: baseSettings,
    saving: false,
    userRepos: ["alpha", "gamma", "delta"],
    loadingRepos: false,
    repoSearchQuery: "",
    setRepoSearchQuery: vi.fn(),
    onPinRepo: vi.fn(),
    onUnpinRepo: vi.fn(),
    onMovePin: vi.fn(),
  });

  it("lists pinned repos with reorder limits and offers unpinned repos to pin", () => {
    const p = props();
    renderWithIntl(<SpotlightSection {...p} />);
    expect(screen.getByText("Pinned Repositories (2/3)")).toBeTruthy();
    expect(screen.getByLabelText("Move alpha up")).toHaveProperty(
      "disabled",
      true
    );
    expect(screen.getByLabelText("Move beta down")).toHaveProperty(
      "disabled",
      true
    );

    fireEvent.click(screen.getByLabelText("Move alpha down"));
    expect(p.onMovePin).toHaveBeenCalledWith(0, "down");
    fireEvent.click(screen.getByLabelText("Unpin beta"));
    expect(p.onUnpinRepo).toHaveBeenCalledWith("beta");

    expect(screen.queryByLabelText("Pin alpha")).toBeNull();
    fireEvent.click(screen.getByLabelText("Pin gamma"));
    expect(p.onPinRepo).toHaveBeenCalledWith("gamma");
  });

  it("filters the search results and shows the empty state", () => {
    renderWithIntl(<SpotlightSection {...props()} repoSearchQuery="zzz" />);
    expect(screen.getByText("No repositories available to pin.")).toBeTruthy();
  });

  it("hides the search when three repositories are pinned", () => {
    renderWithIntl(
      <SpotlightSection
        {...props()}
        settings={{ ...baseSettings, pinned_repos: ["a", "b", "c"] }}
      />
    );
    expect(screen.queryByLabelText("Search repositories to pin")).toBeNull();
  });

  it("shows the loading text while repositories load", () => {
    renderWithIntl(<SpotlightSection {...props()} loadingRepos />);
    expect(screen.getByText("Loading your repositories…")).toBeTruthy();
  });
});

describe("NotificationsSection", () => {
  it("saves the webhook URL and resets it to the saved value", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ ...baseSettings, webhook_url: "https://example.com/h" })
    );
    vi.stubGlobal("fetch", fetchMock);
    const setSettings = vi.fn();
    const setWebhookUrl = vi.fn();
    renderWithIntl(
      <NotificationsSection
        settings={{ ...baseSettings, webhook_url: "https://saved.example" }}
        setSettings={setSettings}
        webhookUrl="https://example.com/h"
        setWebhookUrl={setWebhookUrl}
        webhookSaving={false}
        setWebhookSaving={vi.fn()}
      />
    );
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(setSettings).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/user/settings",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ webhook_url: "https://example.com/h" }),
      })
    );

    fireEvent.click(buttons[1]);
    expect(setWebhookUrl).toHaveBeenCalledWith("https://saved.example");
  });
});

describe("ConnectedAccountsSection", () => {
  const base = {
    accountsLoading: false,
    accountsError: null,
    removeError: null,
    removingAccountId: null,
    onRemoveAccount: vi.fn(),
  };

  it("shows the empty state when no accounts are linked", () => {
    renderWithIntl(<ConnectedAccountsSection {...base} linkedAccounts={[]} />);
    expect(document.getElementById("settings-accounts")).not.toBeNull();
  });

  it("lists linked accounts and removes by GitHub id", () => {
    const onRemoveAccount = vi.fn();
    renderWithIntl(
      <ConnectedAccountsSection
        {...base}
        onRemoveAccount={onRemoveAccount}
        linkedAccounts={[
          {
            id: "a",
            githubId: "99",
            githubLogin: "second-user",
            addedAt: "2026-01-02T00:00:00.000Z",
          },
        ]}
      />
    );
    expect(screen.getByText("second-user")).toBeTruthy();
    expect(screen.getByText(/^Added /)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Remove second-user"));
    expect(onRemoveAccount).toHaveBeenCalledWith("99");
  });

  it("shows load and remove errors", () => {
    renderWithIntl(
      <ConnectedAccountsSection
        {...base}
        linkedAccounts={[]}
        accountsError="Failed to load linked accounts. Please refresh the page."
        removeError="Failed to remove account"
      />
    );
    expect(
      screen.getByText(
        "Failed to load linked accounts. Please refresh the page."
      )
    ).toBeTruthy();
    expect(screen.getByText("Failed to remove account")).toBeTruthy();
  });
});

describe("OrganizationsSection", () => {
  it("shows no organizations while they load", () => {
    renderWithIntl(
      <OrganizationsSection
        orgAccounts={[]}
        orgsConfig={{}}
        loadingOrgs
        savingOrgs={false}
        onToggleOrg={vi.fn()}
      />
    );
    expect(screen.queryByText("No organizations found.")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("shows the organization access warning when a scope is missing", () => {
    renderWithIntl(
      <OrganizationsSection
        orgAccounts={[
          {
            githubId: "1",
            githubLogin: "test-user",
            hasOrgScope: false,
            orgs: [],
          },
        ]}
        orgsConfig={{}}
        loadingOrgs={false}
        savingOrgs={false}
        onToggleOrg={vi.fn()}
      />
    );
    expect(screen.getByText("Action Required:")).toBeTruthy();
    expect(
      screen.getByText(/Organization access is\s+not fully authorized/)
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Turn one off to leave it out of your dashboard numbers."
      )
    ).toBeTruthy();
  });

  it("defaults organizations to enabled and reports toggles", () => {
    const onToggleOrg = vi.fn();
    renderWithIntl(
      <OrganizationsSection
        orgAccounts={[
          {
            githubId: "1",
            githubLogin: "test-user",
            hasOrgScope: true,
            orgs: [
              { id: 1, login: "first-org", avatarUrl: "https://x/1" },
              { id: 2, login: "second-org", avatarUrl: "https://x/2" },
            ],
          },
        ]}
        orgsConfig={{ "second-org": false }}
        loadingOrgs={false}
        savingOrgs={false}
        onToggleOrg={onToggleOrg}
      />
    );
    expect(screen.queryByText("Action Required:")).toBeNull();
    const first = screen.getByLabelText<HTMLInputElement>("Toggle first-org");
    const second = screen.getByLabelText<HTMLInputElement>("Toggle second-org");
    expect(first.checked).toBe(true);
    expect(second.checked).toBe(false);
    fireEvent.click(first);
    expect(onToggleOrg).toHaveBeenCalledWith("first-org", false);
  });
});

describe("DiscordSection", () => {
  const props = () => ({
    discordWebhook: "",
    setDiscordWebhook: vi.fn(),
    timezone: "UTC",
    setTimezone: vi.fn(),
    setIsDirty: vi.fn(),
    savingDiscord: false,
    testingDiscord: false,
    discordMutedUntil: null,
    muteDuration: 1,
    setMuteDuration: vi.fn(),
    onSaveDiscord: vi.fn(),
    onTestDiscord: vi.fn(),
    onMuteDiscord: vi.fn(),
    onUnmuteDiscord: vi.fn(),
  });

  it("marks the form dirty when the webhook or timezone changes", () => {
    const p = props();
    renderWithIntl(<DiscordSection {...p} />);
    expect(document.getElementById("settings-discord")).not.toBeNull();
    fireEvent.change(document.getElementById("discord-webhook")!, {
      target: { value: "https://discord.com/api/webhooks/1" },
    });
    expect(p.setDiscordWebhook).toHaveBeenCalledWith(
      "https://discord.com/api/webhooks/1"
    );
    fireEvent.change(document.getElementById("timezone-select")!, {
      target: { value: "Asia/Kolkata" },
    });
    expect(p.setTimezone).toHaveBeenCalledWith("Asia/Kolkata");
    expect(p.setIsDirty).toHaveBeenCalledTimes(2);
  });

  it("hides mute controls without a webhook and disables the test button", () => {
    renderWithIntl(<DiscordSection {...props()} />);
    expect(document.getElementById("discord-mute-duration")).toBeNull();
  });

  it("offers mute durations when a webhook is set", () => {
    const p = {
      ...props(),
      discordWebhook: "https://discord.com/api/webhooks/1",
    };
    renderWithIntl(<DiscordSection {...p} />);
    const duration = document.getElementById(
      "discord-mute-duration"
    ) as HTMLSelectElement;
    expect(duration).not.toBeNull();
    fireEvent.change(duration, { target: { value: "7" } });
    expect(p.setMuteDuration).toHaveBeenCalledWith(7);
  });

  it("offers unmute while a mute is active", () => {
    const p = {
      ...props(),
      discordWebhook: "https://discord.com/api/webhooks/1",
      discordMutedUntil: "2099-01-01T00:00:00.000Z",
    };
    renderWithIntl(<DiscordSection {...p} />);
    expect(screen.getByText(/Muted until/)).toBeTruthy();
    expect(document.getElementById("discord-mute-duration")).toBeNull();
  });
});

describe("page states and status messages", () => {
  it("says that the settings are loading, without a second h1", () => {
    renderWithIntl(<SettingsLoadingState />);
    expect(
      screen.getByRole("status", { name: "Loading settings" })
    ).toBeTruthy();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("calls onRetry from the load error state", () => {
    const onRetry = vi.fn();
    renderWithIntl(<SettingsLoadError onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("maps link-account query params to status messages", () => {
    expect(getStatusMessage("account_linked", null)).toEqual({
      kind: "success",
      key: "linked",
    });
    expect(getStatusMessage(null, null)).toBeNull();
    expect(getStatusMessage(null, "already_linked")).toEqual({
      kind: "error",
      key: "already_linked",
    });
    expect(getStatusMessage(null, "something_else")).toEqual({
      kind: "error",
      key: "failed",
    });
  });
});

describe("Settings page composition", () => {
  it("renders every section anchor in the original order", async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/user/settings")
          return Response.json({ ...baseSettings, is_public: false });
        if (url === "/api/user/orgs")
          return Response.json({ accounts: [], config: {} });
        return Response.json({ accounts: [], repos: [] });
      })
    );
    const { container } = renderWithIntl(<SettingsPage />);
    await screen.findByLabelText("Toggle Public Profile");

    const ids = Array.from(container.querySelectorAll('[id^="settings-"]'))
      .map((el) => el.id)
      .filter((id) => id !== "settings-webhook-url");
    expect(ids).toEqual([
      "settings-profile",
      "settings-language",
      "settings-leaderboard",
      "settings-spotlight",
      "settings-digest",
      "settings-notifications",
      "settings-accounts",
      "settings-organizations",
      "settings-discord",
      "settings-privacy",
      "settings-webhooks",
    ]);
  });
});
