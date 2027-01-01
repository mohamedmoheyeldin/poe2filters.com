// What the window code knows about the page and about the app behind it. Types only: nothing here
// reaches the built app. The shapes follow the structs in src-tauri/src (main.rs, filters.rs,
// adaptive.rs, site.rs, deeplink.rs) and the engine's Decision and Tuning.

// ---------- the page ----------

/** Elements in index.html that are more than a plain element, by id. Any other id is an HTMLElement. */
interface ElementIds extends Record<DialogId, HTMLDialogElement>, Record<ButtonId, HTMLButtonElement>,
  Record<InputId, HTMLInputElement>, Record<SelectId, HTMLSelectElement> {
  "ad-why": HTMLDetailsElement;
  "ad-more": HTMLDetailsElement;
  "report-text": HTMLTextAreaElement;
}
type DialogId = "how-dialog" | "news-dialog" | "report-dialog" | "link-dialog";
type ButtonId = "install" | "action-main" | "al-test" | "about-check" | "own-add" | "link-ok" | "link-cancel" | "how-ok" | "how-cancel"
  | "cloud-connect" | "cloud-reconnect" | "cloud-save" | "cloud-sync" | "cloud-disconnect-confirm";
type InputId = "ad-intensity" | "ad-level-on" | "ad-level-step" | "ad-class-on" | "ad-class-step" | "ad-valuables"
  | "al-corner-on" | "al-sound-on" | "al-tray-on" | "al-notify-on" | "al-seconds" | "al-volume"
  | "how-hide" | "report-log" | "notify" | "keep-edits" | "keep-running" | "start-at-login"
  | "cloud-auto" | "site-q" | "own-input";
type SelectId = "ad-class-choice" | "ad-pin" | "ad-hold" | "ad-sounds" | "ad-text-size" | "ad-q-class" | "ad-q-rarity" | "ad-q-def" | "al-corner";

interface ById {
  <K extends keyof ElementIds>(id: K): ElementIds[K];
  (id: string): HTMLElement;
}

interface Window { webkitAudioContext?: typeof AudioContext }

// ---------- the app's settings and state ----------

type Schedule = "manual" | "login" | "hours3" | "daily" | "weekly";

/** One filter picked from the site, or the player's own from a share link (it has a code). */
interface SiteChoice { id: string; name: string; by: string; code?: string }

/** What Save sends. */
interface PickedSettings {
  folder: string | null;
  schedule: Schedule;
  notify: boolean;
  keep_edits: boolean;
  keep_running: boolean;
  site: SiteChoice[];
}
interface AppSettings extends PickedSettings { start_at_login: boolean }

interface View {
  version: string;
  /** The release's name as players see it ("Version 1.0"). */
  release: string;
  test_build: boolean;
  settings: AppSettings;
  state: { last_check: number; last_result: string; last_ok: boolean; last_success: number };
  folders: { path: string; exists: boolean }[];
}

interface Report { updated: string[]; unchanged: number; removed: string[]; kept: string[]; folder: string }
interface Plan { filters: { file: string; site_name: string | null; installed: boolean }[]; remove: string[] }
interface AppUpdate { version: string; notes: string | null; can_install: boolean }

/** A poe2filters://install link, already checked by the app. */
interface InstallLink { text: string; filter?: string; auto: boolean; cls: string; level?: number }
interface PendingLink { link?: InstallLink; error?: string }

// ---------- Adaptive Filtering ----------

interface Tuning {
  mode: "auto" | "custom";
  intensity: number;
  level_on: boolean;
  level_step: number;
  class_on: boolean;
  class_step: number;
  class_choice: string;
  valuables: boolean;
  pin: number | null;
  show_again: string[];
  follow: string;
  hold_until_town: boolean;
}
interface AlertSettings {
  corner_on: boolean;
  corner: string;
  seconds: number;
  sound_on: boolean;
  volume: number;
  tray_on: boolean;
  notify_on: boolean;
}
interface AdaptiveSettings {
  on: boolean;
  confirmed: boolean;
  look: string;
  tuning: Tuning;
  log_file: string | null;
  experience: string;
  hide_popup: boolean;
  alert: AlertSettings;
  migrated_from: string;
  game_sounds: string;
  sound_pack: string;
  text_size: string;
}
interface Decision {
  status: string;
  why: { id: string; text: string; shown_again: boolean }[];
  /** Each one: is it a strong warning, and its text. */
  warnings: [boolean, string][];
}
interface AdaptiveStatus {
  log: string;
  decision: Decision | null;
  last: string;
  last_at: number;
  waiting: string;
  file: string;
  reload_at: number;
  history: { at: number; what: string; why: string }[];
  files: { look: string; file: string; at: number; current: boolean }[];
}
interface AdaptiveView {
  settings: AdaptiveSettings;
  status: AdaptiveStatus | null;
  decision: Decision;
  log: string | null;
  file: string | null;
  data_version: string;
  intensity_names: string[];
  strictness_names: string[];
  classes: string[];
  item_classes: string[];
  reload_path: string;
  why_no_reload: string;
}
interface Look { id: string; name: string; description: string; swatch: string[] }
interface SoundChoice { id: string; name: string }
interface AlertLayer { layer: string; ok: boolean; text: string }
interface ProblemReport { app: string; data: string; os: string; look: string; settings: string; class: string; status: string; log: string }

// ---------- poe2filters.com ----------

interface SiteFilter {
  id: string;
  slug?: string;
  source: string;
  name: string;
  author?: string;
  description?: string;
  strictness?: string;
  classes?: string[];
  library?: unknown;
  updatedAt?: number | string;
  swatch?: string[];
}

interface CloudFilter { key: string; strictness: string; style: string; default_name: string }
interface CloudSelection { filter_key: string; display_name: string; status: string; version?: string; message?: string }
interface CloudView {
  available: boolean;
  beta: boolean;
  connected: boolean;
  storage: "keychain" | "file" | null;
  me: { account_name?: string; signin_expires_at?: number; auto_update?: boolean; status?: string; filter_cap?: number } | null;
  catalog: { filters?: CloudFilter[] } | null;
  selections: { selections?: CloudSelection[] } | null;
  error: string | null;
}

// ---------- the app's commands (src-tauri/src/main.rs) ----------

/** Every command the window calls: what it takes and what it answers. */
interface Commands {
  load_view: { takes: undefined; gives: View };
  install_plan: { takes: { settings: PickedSettings }; gives: Plan };
  apply: { takes: { settings: PickedSettings }; gives: { report: Report; view: View } };
  set_keep_running: { takes: { on: boolean }; gives: View };
  set_start_at_login: { takes: { on: boolean }; gives: View };
  pick_folder: { takes: undefined; gives: string | null };
  open_folder: { takes: { path: string }; gives: null };
  remove_everything: { takes: undefined; gives: Report | null };
  check_app_update: { takes: undefined; gives: AppUpdate | null };
  install_app_update: { takes: undefined; gives: null };
  open_link: { takes: { which: string }; gives: null };
  open_contact_email: { takes: undefined; gives: null };
  open_site_filter: { takes: { id: string }; gives: null };
  take_install_link: { takes: undefined; gives: PendingLink | null };
  site_browse: { takes: { q: string; source: string; sort: string; page: number; pick: string }; gives: { items?: SiteFilter[]; more?: boolean } };
  site_resolve: { takes: { text: string }; gives: SiteChoice };
  adaptive_view: { takes: undefined; gives: AdaptiveView };
  adaptive_preview: { takes: { settings: AdaptiveSettings }; gives: Decision };
  adaptive_save: { takes: { settings: AdaptiveSettings }; gives: AdaptiveView };
  adaptive_looks: { takes: undefined; gives: { looks?: Look[]; gameSounds?: SoundChoice[]; soundPacks?: SoundChoice[] } };
  adaptive_would_show: { takes: { settings: AdaptiveSettings; query: { class: string; rarity: string; defenses: string[] } }; gives: { result: string; why: string } };
  adaptive_test_alert: { takes: { alert: AlertSettings }; gives: AlertLayer[] };
  adaptive_dismiss_reload: { takes: undefined; gives: null };
  adaptive_pack_reset: { takes: undefined; gives: string };
  adaptive_pick_log: { takes: undefined; gives: string | null };
  adaptive_report: { takes: { withLog: boolean }; gives: ProblemReport };
  cloud_view: { takes: undefined; gives: CloudView };
  cloud_connect: { takes: undefined; gives: CloudView };
  cloud_save: { takes: { selections: { filter_key: string; display_name: string }[] }; gives: CloudView };
  cloud_set_auto: { takes: { on: boolean }; gives: CloudView };
  cloud_sync_now: { takes: undefined; gives: null };
  cloud_disconnect: { takes: undefined; gives: CloudView };
  cloud_open_website: { takes: undefined; gives: null };
  cloud_open_dashboard: { takes: undefined; gives: null };
}

interface AppWindow {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
  onResized(run: () => void): Promise<() => void>;
}

interface Window {
  /** Put on the page by Tauri ("withGlobalTauri" in tauri.conf.json). */
  __TAURI__: {
    core: {
      invoke<K extends keyof Commands>(command: K, ...args: Commands[K]["takes"] extends undefined ? [] : [Commands[K]["takes"]]): Promise<Commands[K]["gives"]>;
    };
    event: { listen(name: string, run: () => void): Promise<() => void> };
    window: { getCurrentWindow(): AppWindow };
  };
}
