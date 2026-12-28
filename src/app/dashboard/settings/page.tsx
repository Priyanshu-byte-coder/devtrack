"use client";

import { Suspense } from "react";
import PrivacySettings from "@/components/PrivacySettings";
import ConfirmModal from "@/components/ConfirmModal";
import WebhookManager from "@/components/webhook/WebhookManager";
import PageHeader from "@/components/shell/PageHeader";
import SettingsNav, {
  type SettingsNavItem,
} from "@/components/settings/SettingsNav";
import { useTranslations } from "next-intl";
import ProfileSection from "@/components/settings/ProfileSection";
import AppearanceSection from "@/components/settings/AppearanceSection";
import LanguageSection from "@/components/settings/LanguageSection";
import LeaderboardSection from "@/components/settings/LeaderboardSection";
import SpotlightSection from "@/components/settings/SpotlightSection";
import EmailDigestSection from "@/components/settings/EmailDigestSection";
import NotificationsSection from "@/components/settings/NotificationsSection";
import ConnectedAccountsSection from "@/components/settings/ConnectedAccountsSection";
import GitLabSection from "@/components/settings/GitLabSection";
import OrganizationsSection from "@/components/settings/OrganizationsSection";
import DiscordSection from "@/components/settings/DiscordSection";
import {
  SettingsLoadError,
  SettingsLoadingState,
  SettingsPageFallback,
} from "@/components/settings/SettingsPageStates";
import { useSettingsPageController } from "@/hooks/useSettingsPageController";

const SETTINGS_SECTIONS: SettingsNavItem[] = [
  { id: "settings-profile", label: "Profile" },
  { id: "settings-appearance", label: "Appearance" },
  { id: "settings-language", label: "Language" },
  { id: "settings-leaderboard", label: "Leaderboard" },
  { id: "settings-spotlight", label: "Spotlight" },
  { id: "settings-digest", label: "Email digest" },
  { id: "settings-notifications", label: "Notifications" },
  { id: "settings-accounts", label: "Accounts" },
  { id: "settings-gitlab", label: "GitLab" },
  { id: "settings-organizations", label: "Organizations" },
  { id: "settings-discord", label: "Discord" },
  { id: "settings-privacy", label: "Privacy & data" },
  { id: "settings-webhooks", label: "Webhooks" },
];

function SettingsPageContent() {
  const {
    t,
    status,
    loading,
    settings,
    setSettings,
    setLoading,
    setSettingsLoadAttempt,
    statusMessage,
    accountsError,
    accountsLoading,
    bioDraft,
    copyShareLink,
    discordMutedUntil,
    discordWebhook,
    handleCancelLeave,
    handleConfirmLeave,
    handleMovePin,
    handleMuteDiscord,
    handlePinRepo,
    handleRemoveAccount,
    handleSaveBio,
    handleSaveDiscord,
    handleSaveLanguage,
    handleSaveWidgets,
    handleTestDiscord,
    handleToggleLeaderboard,
    handleToggleOrg,
    handleTogglePublic,
    handleToggleWeeklyDigest,
    handleToggleWidget,
    handleUnmuteDiscord,
    handleUnpinRepo,
    isCopied,
    isDirty,
    linkedAccounts,
    loadingOrgs,
    loadingRepos,
    muteDuration,
    orgAccounts,
    orgsConfig,
    preferredLocale,
    profileUrl,
    publicWidgets,
    removeError,
    removingAccountId,
    repoSearchQuery,
    saving,
    savingBio,
    savingDiscord,
    savingLanguage,
    savingOrgs,
    savingWidgets,
    setBioDraft,
    setDiscordWebhook,
    setIsDirty,
    setMuteDuration,
    setRepoSearchQuery,
    setSaving,
    setShowBioPreview,
    setTheme,
    setTimezone,
    setWebhookSaving,
    setWebhookUrl,
    showBioPreview,
    showConfirmModal,
    testingDiscord,
    theme,
    timezone,
    userRepos,
    webhookSaving,
    webhookUrl,
  } = useSettingsPageController();

  if (status === "loading" || loading) {
    return <SettingsLoadingState />;
  }

  if (!settings) {
    return (
      <SettingsLoadError
        onRetry={() => {
          setLoading(true);
          setSettingsLoadAttempt((attempt) => attempt + 1);
        }}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description="Manage your profile and preferences."
      />
      <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-8">
        <SettingsNav items={SETTINGS_SECTIONS} />
        <div className="min-w-0 max-w-3xl">
          {statusMessage && (
            <div
              className={`mb-6 rounded-xl border p-4 text-sm ${
                statusMessage.kind === "success"
                  ? "border-success/30 bg-success/10 text-[var(--success)]"
                  : "border-destructive/30 bg-destructive/10 text-[var(--error)]"
              }`}
            >
              {statusMessage.message}
            </div>
          )}

          <ProfileSection
            settings={settings}
            setSettings={setSettings}
            saving={saving}
            setSaving={setSaving}
            profileUrl={profileUrl}
            copyShareLink={copyShareLink}
            isCopied={isCopied}
            onTogglePublic={handleTogglePublic}
            publicWidgets={publicWidgets}
            onToggleWidget={handleToggleWidget}
            onSaveWidgets={handleSaveWidgets}
            savingWidgets={savingWidgets}
            bioDraft={bioDraft}
            setBioDraft={setBioDraft}
            showBioPreview={showBioPreview}
            setShowBioPreview={setShowBioPreview}
            savingBio={savingBio}
            onSaveBio={handleSaveBio}
            theme={theme}
            setTheme={setTheme}
            isDirty={isDirty}
            setIsDirty={setIsDirty}
          />

          <AppearanceSection />

          <LanguageSection
            preferredLocale={preferredLocale}
            savingLanguage={savingLanguage}
            onSaveLanguage={handleSaveLanguage}
          />

          <LeaderboardSection
            settings={settings}
            saving={saving}
            onToggleLeaderboard={handleToggleLeaderboard}
          />

          <SpotlightSection
            settings={settings}
            saving={saving}
            userRepos={userRepos}
            loadingRepos={loadingRepos}
            repoSearchQuery={repoSearchQuery}
            setRepoSearchQuery={setRepoSearchQuery}
            onPinRepo={handlePinRepo}
            onUnpinRepo={handleUnpinRepo}
            onMovePin={handleMovePin}
          />

          <EmailDigestSection
            settings={settings}
            saving={saving}
            onToggleWeeklyDigest={handleToggleWeeklyDigest}
          />

          <NotificationsSection
            settings={settings}
            setSettings={setSettings}
            webhookUrl={webhookUrl}
            setWebhookUrl={setWebhookUrl}
            webhookSaving={webhookSaving}
            setWebhookSaving={setWebhookSaving}
          />

          <ConnectedAccountsSection
            linkedAccounts={linkedAccounts}
            accountsLoading={accountsLoading}
            accountsError={accountsError}
            removeError={removeError}
            removingAccountId={removingAccountId}
            onRemoveAccount={handleRemoveAccount}
          />

          <GitLabSection />

          <OrganizationsSection
            orgAccounts={orgAccounts}
            orgsConfig={orgsConfig}
            loadingOrgs={loadingOrgs}
            savingOrgs={savingOrgs}
            onToggleOrg={handleToggleOrg}
          />

          <DiscordSection
            discordWebhook={discordWebhook}
            setDiscordWebhook={setDiscordWebhook}
            timezone={timezone}
            setTimezone={setTimezone}
            setIsDirty={setIsDirty}
            savingDiscord={savingDiscord}
            testingDiscord={testingDiscord}
            discordMutedUntil={discordMutedUntil}
            muteDuration={muteDuration}
            setMuteDuration={setMuteDuration}
            onSaveDiscord={handleSaveDiscord}
            onTestDiscord={handleTestDiscord}
            onMuteDiscord={handleMuteDiscord}
            onUnmuteDiscord={handleUnmuteDiscord}
          />

          <div id="settings-privacy" className="scroll-mt-24">
            <PrivacySettings />
          </div>

          <div id="settings-webhooks" className="mt-6 scroll-mt-24">
            <WebhookManager />
          </div>

          <ConfirmModal
            isOpen={showConfirmModal}
            title={t("unsavedTitle")}
            message={t("unsavedMessage")}
            confirmLabel={t("leaveAnyway")}
            cancelLabel={t("stayAndSave")}
            onConfirm={handleConfirmLeave}
            onCancel={handleCancelLeave}
          />
        </div>
      </div>
    </>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsPageFallback />}>
      <SettingsPageContent />
    </Suspense>
  );
}
