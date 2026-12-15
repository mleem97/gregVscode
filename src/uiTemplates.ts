/** Starter snapshots of the five GregUI 0.2.0-preview.7 Unity package screens. */
export const GREGCORE_RUNTIME_SCREENS = [
  { label: "Start menu", file: "MainMenu.uxml", root: "main-menu" },
  { label: "Solo pause", file: "PauseMenu.uxml", root: "pause-menu" },
  { label: "Onboarding", file: "Onboarding.uxml", root: "onboarding" },
  { label: "F1 workspace", file: "SettingsHub.uxml", root: "hub-body" },
  { label: "Shortcut HUD", file: "ShortcutHud.uxml", root: "greg-hud" },
] as const;
