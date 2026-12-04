import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import logoUrl from "./assets/logo.png";
import type { Action, Core, GameState, Impact, Mode, Orb } from "./engine/types";
import { reducer } from "./engine/reducer";
import { MAX_PLANET_SLOTS, MIN_PLANET_SLOTS } from "./engine/constants";
import { newGame } from "./engine/setup";
import { OrbToken } from "./ui/components/OrbToken";
import { ArenaView } from "./ui/components/ArenaView";
import { ToastStack } from "./ui/components/ToastStack";
import { WinCelebration } from "./ui/components/WinCelebration";
import { CoachStrip } from "./ui/components/CoachStrip";
import { TutorialOverlay } from "./ui/components/TutorialOverlay";
import { Tooltip } from "./ui/components/Tooltip";
import { MenuButton } from "./ui/components/MenuButton";
import { MenuItem } from "./ui/components/MenuItem";
import { beginPendingImpactDiff, resolvePendingDiff } from "./ui/utils/pendingDiff";
import type { PendingDiff } from "./ui/utils/pendingDiff";
import { computeImpactPreview, describeImpactOutcome } from "./ui/utils/impactPreview";
import type { ImpactPreview } from "./ui/utils/impactPreview";
import { deriveCoreFeedback } from "./ui/utils/coreFeedback";
import type { ImpactResolvedSummary } from "./ui/utils/coreFeedback";
import { fxForImpact } from "./ui/utils/impactFx";
import { pushToast, pushUniqueToast } from "./ui/utils/toasts";
import { computeProgressFromPlanet, diffProgress } from "./ui/utils/progress";
import type { ColonizeType, ProgressState } from "./ui/utils/progress";
import { computePlanetViz } from "./ui/utils/planetViz";
import type { PlanetViz } from "./ui/utils/planetViz";
import type { CoachHint } from "./ui/utils/coach";
import { getCoachHints } from "./ui/utils/coach";
import { handleKeyDown } from "./ui/utils/shortcuts";
import type { ShortcutContext } from "./ui/utils/shortcuts";
import { pushHistory, undo } from "./ui/utils/history";
import type { HistoryState } from "./ui/utils/history";
import type { ActionEvent, GuideMode } from "./ui/utils/tutorialGuide";
import { nextIndexOnEvent } from "./ui/utils/tutorialGuide";
import { TUTORIAL_STEPS } from "./ui/utils/tutorialSteps";
import { hasSeenTutorial, markSeenTutorial } from "./ui/utils/tutorialStorage";
import { getButtonDisabledReason, getOrbDisabledReason } from "./ui/utils/disabledReasons";
import { validateIntent, type ActionIntent } from "./ui/utils/actionValidation";
import {
  exportMatchCode,
  importMatchCode,
  loadFromLocalStorage,
  saveToLocalStorage,
} from "./ui/utils/save";
import type { SavePayloadV1 } from "./ui/utils/save";
import {
  actionPayload,
  getDrawResult,
  shouldRecordReplay,
  validateReplayBundle,
} from "./ui/utils/actionLog";
import type { ReplayBundleV1, ReplayEntryV1 } from "./ui/utils/actionLog";
import { replayFromStart, validateReplayMatchesCurrent } from "./ui/utils/replay";
import { buildReplayState } from "./ui/utils/replayPreview";
import { DeterminismPanel } from "./ui/components/DeterminismPanel";
import { TurnHandoffOverlay } from "./ui/components/TurnHandoffOverlay";
import { PlayerHeader } from "./ui/components/PlayerHeader";
import { CriticalVignette } from "./ui/components/CriticalVignette";
import { createAiRunner } from "./ai/aiRunner";
import type { AiConfig, AiPersonality } from "./ai/aiTypes";
import { DEMO_ARENA_EVENT_V1, DEMO_FLASH_STATE_V1, DEMO_REPLAY_LOG_V1, DEMO_STATE_V1 } from "./demo/demoState";
import { isDemoModeRequested, isScreenshotModeRequested, loadDemoStateIfRequested } from "./demo/loadDemoState";
import {
  initAudio,
  getAudioDebugSnapshot,
  subscribeAudioDebugSnapshot,
  playSfx,
  setAmbientEnabled,
  playMusic,
  transitionSplashToAmbient,
  startAmbient,
  stopAmbient,
  setAmbientVolume,
  setMasterMuted,
  setSfxEnabled,
  setSfxVolume,
  unlockAudio,
} from "./audio/audioManager";
import { createRateLimiter } from "./audio/hoverLimiter";
import { loadSettings, saveSettings, type UserSettings } from "./ui/utils/settings";
import {
  buildReportBundle,
  copyReportBundleToClipboard,
  downloadTextFile,
  reportBundleToText,
  type FeedbackAnswers,
} from "./ui/utils/reportBundle";
import { PlaytestFeedbackModal } from "./ui/components/PlaytestFeedbackModal";
import { digestState } from "./ui/utils/stateDigest";
import {
  buildShareUrl,
  decodeSetupConfig,
  DEFAULT_SETUP_CONFIG,
  normalizeSetupConfig,
  type SetupConfig,
} from "./ui/utils/shareLink";
import { SplashLoginScreen } from "./ui/screens/SplashLoginScreen";
import { RegisterProfileModal } from "./ui/components/RegisterProfileModal";
import { PinPromptModal } from "./ui/components/PinPromptModal";
import { ProfilePicker } from "./ui/components/ProfilePicker";
import { AppTopHeader } from "./ui/components/AppTopHeader";
import { StatsModal } from "./ui/components/StatsModal";
import { TurnHistoryPanel } from "./ui/components/TurnHistoryPanel";
import { ImpactPreviewPanel } from "./ui/components/ImpactPreviewPanel";
import { useResponsiveLayout } from "./ui/hooks/useResponsiveLayout";
import { appendMatchResult } from "./profile/matchHistory";
import {
  loadMatches,
  loadProfiles,
  loadSession,
  lockSession,
  logout,
  registerProfile,
  setGuestSession,
  verifyProfilePin,
} from "./profile/store";
import type { MatchResult, ProfileId } from "./profile/types";
import { CPU_ID, GUEST_ID } from "./profile/types";
import { isSupabaseConfigured, supabase } from "./lib/supabaseClient";
import packageJson from "../package.json";

type Screen = "SPLASH" | "SETUP" | "GAME";
type Selected = { kind: "NONE" } | { kind: "HAND"; handIndex: number; orb: Orb };
type ImpactTargetChoice = "OPPONENT" | "SELF";
type PlaceBurst = { player: 0 | 1; slotIndex: number; at: number } | null;
type MobileSecondarySection = "players" | "history" | "piles" | "inspect";
export type UIEvent =
  | { kind: "IMPACT_CAST"; at: number; impact: Impact; source: 0 | 1; target: 0 | 1 }
  | { kind: "IMPACT_RESOLVED"; at: number; impact: Impact; source: 0 | 1; target: 0 | 1; affectedSlots: number[] }
  | { kind: "DRAW"; at: number; player: 0 | 1 }
  | { kind: "PLACE"; at: number; player: 0 | 1; slotIndex: number };

const CORES: Core[] = ["LAND", "WATER", "ICE", "LAVA", "GAS"];
const HISTORY_LIMIT = 30;
const RULEBOOK_URL = "/rulebook.html";
const AUDIO_DEV = import.meta.env.DEV;

function openRulebook() {
  window.open(RULEBOOK_URL, "_blank", "noopener,noreferrer");
}

function orbLabel(o: Orb): string {
  if (o.kind === "TERRAFORM") return `Terraform: ${o.t}`;
  if (o.kind === "COLONIZE") return `Colonize: ${o.c}`;
  return `Impact: ${o.i}`;
}
function orbShort(o: Orb): string {
  if (o.kind === "TERRAFORM") return o.t;
  if (o.kind === "COLONIZE") return o.c;
  return o.i;
}
function terraformCount(planet: (Orb | null)[]): number {
  return planet.filter((s) => s?.kind === "TERRAFORM").length;
}
function colonizeTypesCount(planet: (Orb | null)[]): number {
  const set = new Set<string>();
  for (const s of planet) if (s?.kind === "COLONIZE") set.add(s.c);
  return set.size;
}
function abilitiesEnabled(state: GameState, p: 0 | 1): boolean {
  const until = state.players[p].abilities.disabled_until_turn;
  return until === undefined || state.turn > until;
}
function toActionIntent(action: Action): ActionIntent | null {
  switch (action.type) {
    case "DRAW_2":
      return { type: "DRAW_2" };
    case "DISCARD_FROM_HAND":
      return { type: "DISCARD_FROM_HAND", handIndex: action.index };
    case "PLAY_TERRAFORM":
      return { type: "PLAY_TERRAFORM", handIndex: action.handIndex, slotIndex: action.slotIndex };
    case "PLAY_COLONIZE":
      return { type: "PLAY_COLONIZE", handIndex: action.handIndex, slotIndex: action.slotIndex };
    case "PLAY_IMPACT":
      return { type: "PLAY_IMPACT", handIndex: action.handIndex, target: action.target };
    case "WATER_SWAP":
      return { type: "WATER_SWAP", a: action.slotA, b: action.slotB };
    case "GAS_REDRAW":
      return { type: "GAS_REDRAW", handIndex: action.handIndex };
    case "END_PLAY":
      return { type: "END_PLAY" };
    case "ADVANCE":
      return { type: "ADVANCE" };
    default:
      return null;
  }
}

function intentToAction(intent: ActionIntent): Action | null {
  switch (intent.type) {
    case "DRAW_2":
      return { type: "DRAW_2" };
    case "DISCARD_FROM_HAND":
      return { type: "DISCARD_FROM_HAND", index: intent.handIndex };
    case "PLAY_TERRAFORM":
      return { type: "PLAY_TERRAFORM", handIndex: intent.handIndex, slotIndex: intent.slotIndex };
    case "PLAY_COLONIZE":
      return { type: "PLAY_COLONIZE", handIndex: intent.handIndex, slotIndex: intent.slotIndex };
    case "PLAY_IMPACT":
      return { type: "PLAY_IMPACT", handIndex: intent.handIndex, target: intent.target };
    case "WATER_SWAP":
      return { type: "WATER_SWAP", slotA: intent.a, slotB: intent.b };
    case "GAS_REDRAW":
      return { type: "GAS_REDRAW", handIndex: intent.handIndex };
    case "END_PLAY":
      return { type: "END_PLAY" };
    case "ADVANCE":
      return { type: "ADVANCE" };
    default:
      return null;
  }
}

function usedAbilityKeys(player: GameState["players"][number]) {
  const keys: string[] = [];
  if (player.abilities.land_free_terraform_used_turn) keys.push("LAND_FREE_TERRAFORM_USED");
  if (player.abilities.water_swap_used_turn) keys.push("WATER_SWAP_USED");
  if (player.abilities.ice_shield_used_turn) keys.push("ICE_SHIELD_USED");
  if (player.abilities.gas_redraw_used_turn) keys.push("GAS_REDRAW_USED");
  if (player.abilities.plant_block_used_round) keys.push("PLANT_MITIGATION_USED");
  if (player.abilities.hightech_redirect_used) keys.push("HIGHTECH_REDIRECT_USED");
  return keys;
}

function shouldRecordHistory(action: Action): boolean {
  switch (action.type) {
    case "DRAW_2":
    case "DISCARD_FROM_HAND":
    case "PLAY_TERRAFORM":
    case "PLAY_COLONIZE":
    case "PLAY_IMPACT":
    case "WATER_SWAP":
    case "GAS_REDRAW":
    case "END_PLAY":
    case "ADVANCE":
      return true;
    case "NEW_GAME":
      return false;
    default:
      return false;
  }
}

function getTerraformInfo(t: Core) {
  switch (t) {
    case "LAND":
      return "Land: stable terraform. Core passive grants a free Terraform each turn.";
    case "WATER":
      return "Water: adaptive terraform. Core passive swaps two Terraform orbs each turn.";
    case "ICE":
      return "Ice: defensive terraform. Core passive shields the first impact against you.";
    case "LAVA":
      return "Lava: volatile terraform. Core passive boosts your impacts by +1 severity.";
    case "GAS":
      return "Gas: flexible terraform. Core passive lets you Shift-click a hand orb to redraw.";
    default:
      return "Terraform: build your planet.";
  }
}

function getColonizeInfoText(c: "PLANT" | "ANIMAL" | "SENTIENT" | "HIGH_TECH") {
  switch (c) {
    case "PLANT":
      return "Plant: enables Plant mitigation when abilities are ready.";
    case "ANIMAL":
      return "Animal: standard colonization type toward victory.";
    case "SENTIENT":
      return "Sentient: unlocks higher-tier colonization.";
    case "HIGH_TECH":
      return "High-Tech: enables redirect once per game.";
    default:
      return "Colonize: contributes toward victory.";
  }
}

const COLONIZE_LABELS: Record<ColonizeType, string> = {
  PLANT: "Plant",
  ANIMAL: "Animal",
  SENTIENT: "Sentient",
  HIGH_TECH: "High-Tech",
};

function getImpactInfo(impact: Impact) {
  switch (impact) {
    case "METEOR":
      return "Meteor: remove Terraform (severity determines count).";
    case "TORNADO":
      return "Tornado: strip Terraform from a planet.";
    case "QUAKE":
      return "Quake: destabilize, removing Terraform.";
    case "SOLAR_FLARE":
      return "Solar Flare: disables abilities for the target's next turn.";
    case "DISEASE":
      return "Disease: removes Colonize (Water planets are more vulnerable).";
    case "TEMPORAL_VORTEX":
      return "Temporal Vortex: rewinds the planet to an earlier state.";
    case "BLACK_HOLE":
      return "Black Hole: removes Colonize if present, otherwise Terraform.";
    default:
      return "Impact: disruptive effect.";
  }
}

function orbTooltip(o: Orb): string {
  if (o.kind === "TERRAFORM") {
    return `${orbLabel(o)} — Terraform orbs build your planet. ${getTerraformInfo(o.t)}`;
  }
  if (o.kind === "COLONIZE") {
    return `${orbLabel(o)} — Colonize on Terraform slots. ${getColonizeInfoText(o.c)}`;
  }
  return `${orbLabel(o)} — ${getImpactInfo(o.i)}`;
}

function corePassiveTooltip(core: Core): string {
  const info = getCoreInfo(core);
  return `Passive: ${info.passive} Weakness: ${info.weakness}`;
}

function getFirstTurnHint(core: Core) {
  switch (core) {
    case "LAND":
      return "Recommended first turn: play a Terraform early to trigger the free Land terraform and aim for 3 total.";
    case "WATER":
      return "Recommended first turn: build Terraform, then consider a Water Swap to align your best slots.";
    case "ICE":
      return "Recommended first turn: focus on Terraform while your Ice Shield is ready; impacts are safer to absorb.";
    case "LAVA":
      return "Recommended first turn: consider an early impact to leverage +1 severity pressure.";
    case "GAS":
      return "Recommended first turn: Shift-click redraw once to fish for key Terraform or Colonize.";
    default:
      return "Recommended first turn: establish Terraform and set up for Colonize types.";
  }
}

export default function App() {
  const demoRequested = useMemo(() => isDemoModeRequested(), []);
  const shotsMode = useMemo(() => isScreenshotModeRequested(), []);
  const demoState = useMemo(() => loadDemoStateIfRequested(), [demoRequested]);
  const initialSeed = useMemo(() => (demoState ? demoState.seed : Date.now()), [demoState]);
  const initial = useMemo(
    () => demoState ?? newGame("LOCAL_2P", "LAND", "ICE", initialSeed, { handCap: 3 }),
    [demoState, initialSeed]
  );
  const [history, setHistory] = useState<HistoryState<GameState>>({
    past: [],
    present: initial,
    future: [],
  });
  const state = history.present;
  const [lastAction, setLastAction] = useState<Action | null>(null);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const demoBypassSplash = useMemo(() => demoRequested || shotsMode, [demoRequested, shotsMode]);
  const [screen, setScreen] = useState<Screen>(demoState ? "GAME" : (demoBypassSplash ? "SETUP" : "SPLASH"));
  const [mode] = useState<Mode>("LOCAL_2P"); // Local 2P wired
  const [isDemoActive, setIsDemoActive] = useState(Boolean(demoState));
  const [p0Core, setP0Core] = useState<Core>("LAND");
  const [p1Core, setP1Core] = useState<Core>("ICE");
  const [playVsComputer, setPlayVsComputer] = useState(false);
  const [profiles, setProfiles] = useState(() => loadProfiles());
  const [selectedLoginProfileId, setSelectedLoginProfileId] = useState<ProfileId | null>(null);
  const [rememberMe, setRememberMe] = useState(true);
  const [activeProfileId, setActiveProfileId] = useState<ProfileId>(() => (demoBypassSplash ? GUEST_ID : loadSession().activeProfileId));
  const [p0ProfileId, setP0ProfileId] = useState<ProfileId>(() => localStorage.getItem("po_last_p0_profile_v1") ?? GUEST_ID);
  const [p1ProfileId, setP1ProfileId] = useState<ProfileId>(() => localStorage.getItem("po_last_p1_profile_v1") ?? GUEST_ID);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [matches, setMatches] = useState<MatchResult[]>(() => loadMatches());
  const [aiDifficulty, setAiDifficulty] = useState<AiConfig["difficulty"]>("EASY");
  const [aiSpeed, setAiSpeed] = useState<AiConfig["speed"]>("NORMAL");
  const [aiPersonality, setAiPersonality] = useState<AiPersonality>("BALANCED");
  const [aiPaused, setAiPaused] = useState(false);
  const [selected, setSelected] = useState<Selected>({ kind: "NONE" });
  const [hoveredHandIndex, setHoveredHandIndex] = useState<number | null>(null);
  const [hoveredImpactIndex, setHoveredImpactIndex] = useState<number | null>(null);
  const [seedInput, setSeedInput] = useState<string>(() => String(initial.seed));
  const [showInspector, setShowInspector] = useState(false);
  const [showDebugInfo, setShowDebugInfo] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("po_show_debug_info") === "1";
  });
  const [backendStatus, setBackendStatus] = useState<"idle" | "configured" | "connected" | "unreachable">(
    isSupabaseConfigured ? "configured" : "idle"
  );
  const [showDeterminismTools, setShowDeterminismTools] = useState(false);
  const [impactTarget, setImpactTarget] = useState<ImpactTargetChoice>("OPPONENT");
  const [showHowTo, setShowHowTo] = useState(false);
  const [coachEnabled, setCoachEnabled] = useState(true);
  const [setupHandSize, setSetupHandSize] = useState(3);
  const [setupCoreSize, setSetupCoreSize] = useState(DEFAULT_SETUP_CONFIG.coreSize);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [gameMenuOpen, setGameMenuOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [helpMenuOpen, setHelpMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  const [lastSetupConfig, setLastSetupConfig] = useState<SetupConfig | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [audioHint, setAudioHint] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportCode, setExportCode] = useState("");
  const [importCode, setImportCode] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importPayload, setImportPayload] = useState<SavePayloadV1 | null>(null);
  const [replayExportOpen, setReplayExportOpen] = useState(false);
  const [replayImportOpen, setReplayImportOpen] = useState(false);
  const [replayExportCode, setReplayExportCode] = useState("");
  const [replayImportCode, setReplayImportCode] = useState("");
  const [replayImportError, setReplayImportError] = useState<string | null>(null);
  const [replayImportBundle, setReplayImportBundle] = useState<ReplayBundleV1 | null>(null);
  const [actionLog, setActionLog] = useState<ReplayEntryV1[]>([]);
  const [playtestFeedbackOpen, setPlaytestFeedbackOpen] = useState(false);
  const [feedbackPromptShown, setFeedbackPromptShown] = useState(false);
  const [feedbackAnswers, setFeedbackAnswers] = useState<FeedbackAnswers>({
    fun: "unsure",
    clarity: "mixed",
    difficulty: "ok",
    comments: "",
    selected: [],
  });
  const [uiEvents, setUiEvents] = useState<UIEvent[]>([]);
  const [placeBurst, setPlaceBurst] = useState<PlaceBurst>(null);
  const [arenaEvent, setArenaEvent] = useState<UIEvent | null>(null);
  const [flashState, setFlashState] = useState<{
    target: 0 | 1;
    slots: number[];
    until: number;
    fxImpact?: Impact;
  } | null>(null);
  const pendingDiffRef = useRef<PendingDiff>(null);
  const [audioDebugSnapshot, setAudioDebugSnapshot] = useState(() => getAudioDebugSnapshot());
  const audioSnapshotRef = useRef(audioDebugSnapshot);
  const unlockPromiseRef = useRef<Promise<boolean> | null>(null);

  const audioTrace = useCallback((message: string, details?: unknown) => {
    if (!AUDIO_DEV) return;
    if (details === undefined) {
      console.debug(`[audio] ${message}`);
      return;
    }
    console.debug(`[audio] ${message}`, details);
  }, []);
  const hoverSfxLimiterRef = useRef(createRateLimiter(200));
  const prevGamePhaseForSfxRef = useRef(state.phase);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialMode, setTutorialMode] = useState<GuideMode>("GUIDED");
  const [tutorialIndex, setTutorialIndex] = useState(0);
  const [lastActionEvent, setLastActionEvent] = useState<ActionEvent | null>(null);
  const [corePulse, setCorePulse] = useState<{ player: 0 | 1; key: string; until: number } | null>(null);
  const [progressPulse, setProgressPulse] = useState<{
    0: { types: ColonizeType[]; until: number } | null;
    1: { types: ColonizeType[]; until: number } | null;
  }>({ 0: null, 1: null });
  const [winCelebration, setWinCelebration] = useState<{ player: 0 | 1; until: number } | null>(null);
  const [turnHandoff, setTurnHandoff] = useState<{ open: boolean; player: 0 | 1 } | null>(null);
  const [endgamePulse, setEndgamePulse] = useState(false);
  const [fracturePlayer, setFracturePlayer] = useState<0 | 1 | null>(null);
  const prevStateRef = useRef<GameState | null>(null);
  const prevActiveRef = useRef(state.active);
  const prevPhaseRef = useRef(state.phase);
  const lastImpactEventRef = useRef<ImpactResolvedSummary | null>(null);
  const lastImpactProcessedRef = useRef<number | null>(null);
  const prevProgressRef = useRef<{ 0: ProgressState; 1: ProgressState } | null>(null);
  const autosaveAtRef = useRef(0);
  const autosaveTimerRef = useRef<number | null>(null);
  const autosaveStateRef = useRef<GameState | null>(null);
  const initialStateRef = useRef<GameState | null>(null);
  const replayEntryCounterRef = useRef(0);
  const isPreviewMode = previewIndex !== null;
  const previewState = useMemo(() => {
    if (previewIndex === null) return null;
    const initialReplayState = initialStateRef.current ?? state;
    return buildReplayState(initialReplayState, actionLog, previewIndex, reducer);
  }, [actionLog, previewIndex, state]);
  const displayedState = previewState ?? state;

  const drawRef = useRef<HTMLButtonElement | null>(null);
  const endPlayRef = useRef<HTMLButtonElement | null>(null);
  const shareCfgAppliedRef = useRef(false);

  useEffect(() => {
    if (!supabase) return;

    let cancelled = false;
    void supabase.auth.getSession()
      .then(({ error }) => {
        if (cancelled) return;
        setBackendStatus(error ? "unreachable" : "connected");
      })
      .catch(() => {
        if (cancelled) return;
        setBackendStatus("unreachable");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (demoState || demoBypassSplash) return;
    // Ensure every fresh mount starts on the splash screen.
    // This avoids browsers restoring an in-progress screen from a cached session state.
    setScreen("SPLASH");
  }, [demoBypassSplash, demoState]);

  useEffect(() => {
    if (profiles.length === 0) {
      setSelectedLoginProfileId(null);
      return;
    }
    setSelectedLoginProfileId((prev) => {
      if (prev && profiles.some((profile) => profile.id === prev)) return prev;
      const sessionProfileId = loadSession().activeProfileId;
      if (sessionProfileId !== GUEST_ID && profiles.some((profile) => profile.id === sessionProfileId)) return sessionProfileId;
      return profiles[0]?.id ?? null;
    });
  }, [profiles]);

  useEffect(() => {
    if (demoBypassSplash) {
      setActiveProfileId(GUEST_ID);
      setP0ProfileId(GUEST_ID);
      setP1ProfileId(GUEST_ID);
      setScreen(demoState ? "GAME" : "SETUP");
      return;
    }

    const session = loadSession();
    if (session.activeProfileId === GUEST_ID) {
      setActiveProfileId(GUEST_ID);
      setP0ProfileId((prev) => prev || GUEST_ID);
      setScreen("SPLASH");
      return;
    }

    setActiveProfileId(session.activeProfileId);
    setP0ProfileId((prev) => prev || session.activeProfileId);
    setScreen("SPLASH");
  }, [demoBypassSplash, demoState]);
  const advanceRef = useRef<HTMLButtonElement | null>(null);
  const undoRef = useRef<HTMLButtonElement | null>(null);
  const stateRef = useRef(state);
  const uiOverlayRef = useRef(false);
  const aiConfigRef = useRef<AiConfig>({
    enabled: false,
    player: 1,
    difficulty: "EASY",
    speed: "NORMAL",
    personality: "BALANCED",
  });
  const aiRunnerRef = useRef<ReturnType<typeof createAiRunner> | null>(null);

  // Water swap (two-click) selection; only active if selected.kind === NONE
  const [waterSwapPick, setWaterSwapPick] = useState<number | null>(null);
  const isDev = import.meta.env.DEV;
  const responsiveLayout = useResponsiveLayout();
  const isMobileLayout = responsiveLayout.isMobile || (responsiveLayout.isTablet && responsiveLayout.isCoarsePointer);
  const isTabletLayout = responsiveLayout.isTablet && !isMobileLayout;
  const [mobileSecondarySection, setMobileSecondarySection] = useState<MobileSecondarySection>("players");
  const [setupAdvancedOpen, setSetupAdvancedOpen] = useState(false);

  useEffect(() => {
    if (!demoState) return;
    setActionLog(structuredClone(DEMO_REPLAY_LOG_V1));
    setArenaEvent(structuredClone(DEMO_ARENA_EVENT_V1));
    setFlashState({
      target: DEMO_FLASH_STATE_V1.target,
      slots: [...DEMO_FLASH_STATE_V1.slots],
      fxImpact: DEMO_FLASH_STATE_V1.fxImpact,
      until: Date.now() + 60_000,
    });
    setIsHistoryOpen(false);
    setTutorialOpen(false);
    setTutorialIndex(0);
    setTutorialMode("GUIDED");
    initialStateRef.current = structuredClone(demoState);
    autosaveStateRef.current = demoState;
    autosaveAtRef.current = Date.now();
  }, [demoState]);

  const containerStyle: React.CSSProperties = {
    fontFamily: "system-ui, sans-serif",
    padding: 12,
    width: "100%",
    maxWidth: 1200,
    boxSizing: "border-box",
    margin: "0 auto",
  };

  const active = state.active;
  const other: 0 | 1 = active === 0 ? 1 : 0;

  const activeHand = state.players[active].hand;
  const displayActive = displayedState.active;
  const displayHand = displayedState.players[displayActive].hand;

  const displayedP0Progress = useMemo(
    () => computeProgressFromPlanet(displayedState.players[0].planet.slots),
    [displayedState.players[0].planet.slots]
  );
  const displayedP1Progress = useMemo(
    () => computeProgressFromPlanet(displayedState.players[1].planet.slots),
    [displayedState.players[1].planet.slots]
  );
  const displayedP0Viz = useMemo(() => computePlanetViz(displayedState.players[0].planet.slots), [displayedState.players[0].planet.slots]);
  const displayedP1Viz = useMemo(() => computePlanetViz(displayedState.players[1].planet.slots), [displayedState.players[1].planet.slots]);


  const p0Progress = useMemo(
    () => computeProgressFromPlanet(state.players[0].planet.slots),
    [state.players[0].planet.slots]
  );
  const p1Progress = useMemo(
    () => computeProgressFromPlanet(state.players[1].planet.slots),
    [state.players[1].planet.slots]
  );
  const p0Viz = useMemo(() => computePlanetViz(state.players[0].planet.slots), [state.players[0].planet.slots]);
  const p1Viz = useMemo(() => computePlanetViz(state.players[1].planet.slots), [state.players[1].planet.slots]);
  const p0LifeCurrent = p0Progress.unlockedCount;
  const p1LifeCurrent = p1Progress.unlockedCount;
  const p0LifeMax = 4;
  const p1LifeMax = 4;
  const criticalPlayer: 0 | 1 | null = useMemo(() => {
    const p0Critical = p0LifeCurrent <= 1;
    const p1Critical = p1LifeCurrent <= 1;
    if (!p0Critical && !p1Critical) return null;
    if (p0Critical && !p1Critical) return 0;
    if (p1Critical && !p0Critical) return 1;
    return p0LifeCurrent <= p1LifeCurrent ? 0 : 1;
  }, [p0LifeCurrent, p1LifeCurrent]);

  const losingPlayer: 0 | 1 | null = useMemo(() => {
    if (p0LifeCurrent === 0 && p1LifeCurrent === 0) {
      if (state.phase === "GAME_OVER" && state.winner !== undefined) {
        return state.winner === 0 ? 1 : 0;
      }
      return null;
    }
    if (p0LifeCurrent === 0) return 0;
    if (p1LifeCurrent === 0) return 1;
    if (state.phase === "GAME_OVER" && state.winner !== undefined) {
      return state.winner === 0 ? 1 : 0;
    }
    return null;
  }, [p0LifeCurrent, p1LifeCurrent, state.phase, state.winner]);

  const criticalIntensity = useMemo(() => {
    if (criticalPlayer === null || shotsMode) return 0;
    const current = criticalPlayer === 0 ? p0LifeCurrent : p1LifeCurrent;
    const max = criticalPlayer === 0 ? p0LifeMax : p1LifeMax;
    if (max <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, current / max));
    const intensity = 0.25 + (1 - ratio) * 0.3;
    return Math.max(0.2, Math.min(0.55, intensity));
  }, [criticalPlayer, p0LifeCurrent, p0LifeMax, p1LifeCurrent, p1LifeMax, shotsMode]);

  const prevLosingPlayerRef = useRef<0 | 1 | null>(null);

  const playsRemaining = state.counters.playsRemaining;
  const impactsRemaining = state.counters.impactsRemaining;

  const isPlayPhase = state.phase === "PLAY";
  const isLastPlay = isPlayPhase && playsRemaining === 1;
  const endPlayReady = isPlayPhase && playsRemaining === 0 && impactsRemaining === 0;

  const validationCtx = useMemo(
    () => ({
      activePlayer: active,
      playsRemaining,
      impactsRemaining,
      abilitiesEnabled: (p: 0 | 1) => abilitiesEnabled(state, p),
      handSizeLimit: state.handCap ?? 3,
      hasUndoHistory: history.past.length > 0 && mode === "LOCAL_2P" && state.phase !== "GAME_OVER",
    }),
    [active, history.past.length, impactsRemaining, mode, playsRemaining, state],
  );

  const drawDisabledReason = getButtonDisabledReason(state, "DRAW", validationCtx);
  const endPlayDisabledReason = getButtonDisabledReason(state, "END_PLAY", validationCtx);
  const advanceDisabledReason = getButtonDisabledReason(state, "ADVANCE", validationCtx);

  const canDraw = drawDisabledReason === null;
  const canEndPlay = endPlayDisabledReason === null;
  const canAdvance = advanceDisabledReason === null;
  const advanceReady = !isPlayPhase && canAdvance;
  const canPlayImpact =
    selected.kind === "HAND" &&
    selected.orb.kind === "IMPACT" &&
    validateIntent(
      state,
      { type: "PLAY_IMPACT", handIndex: selected.handIndex, target: impactTarget === "SELF" ? active : other },
      validationCtx,
    ).ok;

  const selectedImpactOutcome = useMemo(() => {
    if (isPreviewMode || !canPlayImpact || selected.kind !== "HAND" || selected.orb.kind !== "IMPACT") {
      return null;
    }
    return describeImpactOutcome(state, selected.handIndex, impactTarget === "SELF" ? active : other);
  }, [active, canPlayImpact, impactTarget, isPreviewMode, other, selected, state]);

  const actionBannerText = useMemo(() => {
    if (arenaEvent?.kind === "IMPACT_CAST" || arenaEvent?.kind === "IMPACT_RESOLVED") {
      return "RESOLVING…";
    }
    if (state.phase === "DRAW") {
      return "DRAW PHASE — Press Draw to pull from Temporal Anomaly";
    }
    if (selected.kind === "HAND" && selected.orb.kind === "IMPACT" && state.phase === "PLAY") {
      return "TARGETING — Choose a target";
    }
    if (state.phase === "PLAY") {
      return "PLAY PHASE — Select an orb, then choose a slot";
    }
    if (state.phase === "RESOLVE") {
      return "RESOLVING…";
    }
    return "PLAY PHASE — Select an orb, then choose a slot";
  }, [arenaEvent, selected, state.phase]);
  const showDiscard = state.phase === "DRAW" && state.players[state.active].hand.length > (state.handCap ?? 3);
  const canUndo = validationCtx.hasUndoHistory ?? false;

  const canWaterSwap = validateIntent(state, { type: "WATER_SWAP", a: 0, b: 1 }, validationCtx).ok;

  const canGasRedraw =
    activeHand.length > 0 && validateIntent(state, { type: "GAS_REDRAW", handIndex: 0 }, validationCtx).ok;

  const legalSlotsByPlayer = useMemo(() => {
    const computeSlots = (player: 0 | 1) => {
      const legal = new Set<number>();
      if (selected.kind !== "HAND") return legal;
      if (player !== active) return legal;
      if (selected.orb.kind === "IMPACT") return legal;
      for (let i = 0; i < state.players[player].planet.slots.length; i += 1) {
        const intent =
          selected.orb.kind === "TERRAFORM"
            ? { type: "PLAY_TERRAFORM" as const, handIndex: selected.handIndex, slotIndex: i }
            : { type: "PLAY_COLONIZE" as const, handIndex: selected.handIndex, slotIndex: i };
        if (validateIntent(state, intent, validationCtx).ok) {
          legal.add(i);
        }
      }
      return legal;
    };

    return {
      0: computeSlots(0),
      1: computeSlots(1),
    } as const;
  }, [active, selected, state, validationCtx]);

  const showSlotAffordances = selected.kind === "HAND" && selected.orb.kind !== "IMPACT" && state.phase === "PLAY";

  const allowAutoFocus = responsiveLayout.canHover;

  useEffect(() => {
    if (!flashState) return;
    const ms = Math.max(0, flashState.until - Date.now());
    const timer = window.setTimeout(() => setFlashState(null), ms);
    return () => window.clearTimeout(timer);
  }, [flashState]);

  useEffect(() => {
    if (!corePulse) return;
    const ms = Math.max(0, corePulse.until - Date.now());
    const timer = window.setTimeout(() => setCorePulse(null), ms);
    return () => window.clearTimeout(timer);
  }, [corePulse]);

  useEffect(() => {
    if (!progressPulse[0] && !progressPulse[1]) return;
    const timers: number[] = [];
    (["0", "1"] as const).forEach((playerKey) => {
      const player = Number(playerKey) as 0 | 1;
      const entry = progressPulse[player];
      if (!entry) return;
      const ms = Math.max(0, entry.until - Date.now());
      const timer = window.setTimeout(() => {
        setProgressPulse((prev) => (prev[player]?.until === entry.until ? { ...prev, [player]: null } : prev));
      }, ms);
      timers.push(timer);
    });
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [progressPulse]);

  useEffect(() => {
    const prev = prevLosingPlayerRef.current;
    prevLosingPlayerRef.current = losingPlayer;
    if (losingPlayer === null || prev === losingPlayer) return;

    setEndgamePulse(true);
    setFracturePlayer(losingPlayer);
    const timer = window.setTimeout(() => {
      setEndgamePulse(false);
      setFracturePlayer((current) => (current === losingPlayer ? null : current));
    }, 900);

    return () => {
      window.clearTimeout(timer);
    };
  }, [losingPlayer]);

  useEffect(() => {
    if (!winCelebration) return;
    const ms = Math.max(0, winCelebration.until - Date.now());
    const timer = window.setTimeout(() => setWinCelebration(null), ms);
    return () => window.clearTimeout(timer);
  }, [winCelebration]);

  function pushUiEvent(event: UIEvent) {
    setUiEvents((prev) => [...prev.slice(-24), event]);
    setArenaEvent(event);
  }

  function emitActionEvent(event: ActionEvent) {
    setLastActionEvent(event);
  }

  const attemptAudioUnlock = useCallback((source = "unknown"): Promise<boolean> => {
    const before = audioSnapshotRef.current;
    audioTrace(`unlock gesture received source=${source}`);
    audioTrace(`locked=${String(before.locked)} before unlock`);
    if (!before.locked) {
      setAudioHint(null);
      return Promise.resolve(true);
    }
    if (unlockPromiseRef.current) {
      return unlockPromiseRef.current;
    }

    const unlockPromise = unlockAudio(source)
      .then((unlocked) => {
        if (unlocked) {
          audioTrace("unlock success");
          audioTrace("locked=false");
          setAudioHint(null);
          return true;
        }
        audioTrace("unlock failed");
        setAudioHint(AUDIO_DEV ? "Audio unlock failed (dev): check console [audio] logs." : "Audio is still locked. Tap again to retry.");
        return false;
      })
      .catch((error: unknown) => {
        audioTrace("unlock failed", error);
        setAudioHint(AUDIO_DEV ? "Audio unlock failed (dev): check console [audio] logs." : "Audio is still locked. Tap again to retry.");
        return false;
      })
      .finally(() => {
        unlockPromiseRef.current = null;
      });

    unlockPromiseRef.current = unlockPromise;
    return unlockPromise;
  }, []);

  const exitSplashToLobby = useCallback(async (source: string) => {
    await attemptAudioUnlock(source);
    await transitionSplashToAmbient(1000);
    setScreen("SETUP");
  }, [attemptAudioUnlock, transitionSplashToAmbient]);

  useEffect(() => {
    if (screen !== "GAME") return;
    if (hasSeenTutorial()) return;
    setTutorialMode("GUIDED");
    setTutorialIndex(0);
    setTutorialOpen(true);
  }, [screen]);

  useEffect(() => {
    if (!pendingDiffRef.current) return;

    const resolved = resolvePendingDiff(pendingDiffRef.current, state);
    if (!resolved) return;

    setArenaEvent(resolved);
    setUiEvents((prev) => [resolved, ...prev]);

    setFlashState({
      target: resolved.target,
      slots: resolved.affectedSlots,
      until: Date.now() + 900,
      fxImpact: resolved.impact,
    });

    pendingDiffRef.current = null;
  }, [state]);

  useEffect(() => {
    if (arenaEvent?.kind === "IMPACT_RESOLVED") {
      lastImpactEventRef.current = arenaEvent;
      playSfx("impactLand", { volumeMul: 1.1 });
    }
  }, [arenaEvent]);

  useEffect(() => {
    if (!placeBurst) return;
    const timer = window.setTimeout(() => {
      setPlaceBurst((prev) => (prev?.at === placeBurst.at ? null : prev));
    }, 520);
    return () => window.clearTimeout(timer);
  }, [placeBurst]);

  useEffect(() => {
    if (arenaEvent?.kind === "IMPACT_RESOLVED") {
      clearSelection();
    }
  }, [arenaEvent]);

  useEffect(() => {
    if (isDemoActive) {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      return;
    }
    if (screen !== "GAME") {
      prevStateRef.current = state;
      return;
    }
    const prev = prevStateRef.current;
    const lastImpact = lastImpactEventRef.current;
    const shouldUseImpact =
      lastImpact && lastImpact.at !== lastImpactProcessedRef.current ? lastImpact : undefined;
    if (prev) {
      const events = deriveCoreFeedback(prev, state, shouldUseImpact);
      let nextPulse: { player: 0 | 1; key: string } | null = null;
      events.forEach((event) => {
        if (event.kind === "TOAST") {
          if (event.key === "ICE_SHIELD_USED" || event.key === "PLANT_MITIGATION_USED") {
            playSfx("impactLand", { volumeMul: 0.8 });
          }
          const toastId = `${event.key}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          pushUniqueToast(
            `turn-${state.turn}-p${event.player}-${event.key}`,
            {
              id: toastId,
              tone: event.tone,
              title: event.title,
              detail: event.detail,
              at: Date.now(),
            },
            1500,
          );
        } else if (event.kind === "CORE_PULSE") {
          nextPulse = { player: event.player, key: event.key };
        }
      });
      if (nextPulse) {
        setCorePulse({ ...nextPulse, until: Date.now() + 900 });
      }
    }
    if (shouldUseImpact) {
      lastImpactProcessedRef.current = shouldUseImpact.at;
    }
    prevStateRef.current = state;
  }, [isDemoActive, screen, state]);

  useEffect(() => {
    const next: { 0: ProgressState; 1: ProgressState } = { 0: p0Progress, 1: p1Progress };
    if (screen !== "GAME") {
      prevProgressRef.current = next;
      return;
    }
    const prev = prevProgressRef.current;
    if (!prev) {
      prevProgressRef.current = next;
      return;
    }

    const now = Date.now();
    ([0, 1] as const).forEach((player) => {
      const newlyUnlocked = diffProgress(prev[player], next[player]);
      if (newlyUnlocked.length > 0) {
        playSfx("unlock");
        newlyUnlocked.forEach((type) => {
          pushToast({
            id: `unlock-${player}-${type}-${now}-${Math.random().toString(36).slice(2, 7)}`,
            tone: "good",
            title: `Unlocked: ${COLONIZE_LABELS[type]}`,
            detail: "New life form established.",
            at: now,
          });
        });
        setProgressPulse((current) => ({
          ...current,
          [player]: { types: newlyUnlocked, until: now + 900 },
        }));
      }

      if (!prev[player].hasAll && next[player].hasAll) {
        pushToast({
          id: `unlock-all-${player}-${now}-${Math.random().toString(36).slice(2, 7)}`,
          tone: "good",
          title: "All 4 life types unlocked!",
          detail: `Player ${player + 1} completed colonization.`,
          at: now,
        });
        setWinCelebration({ player, until: now + 1400 });
      }
    });

    prevProgressRef.current = next;
  }, [p0Progress, p1Progress, screen]);

  useEffect(() => {
    if (!tutorialOpen) return;
    if (tutorialMode !== "GUIDED") return;
    if (!lastActionEvent) return;
    const nextIndex = nextIndexOnEvent(
      TUTORIAL_STEPS,
      tutorialIndex,
      lastActionEvent,
      state.active,
      tutorialMode
    );
    if (nextIndex !== tutorialIndex) {
      setTutorialIndex(nextIndex);
    }
  }, [lastActionEvent, state.active, tutorialIndex, tutorialMode, tutorialOpen]);

  const selectedImpactIndex =
    selected.kind === "HAND" && selected.orb.kind === "IMPACT" ? selected.handIndex : null;
  const impactPreviewIndex = selectedImpactIndex ?? hoveredImpactIndex;
  const impactPreviewTarget = selectedImpactIndex !== null && impactTarget === "SELF" ? active : other;

  const hoveredImpactPreview: ImpactPreview | null = useMemo(() => {
    if (screen !== "GAME") return null;

    if (impactPreviewIndex !== null) {
      const orb = activeHand[impactPreviewIndex];
      if (orb?.kind === "IMPACT") {
        return computeImpactPreview(state, orb.i, active, impactPreviewTarget);
      }
    }

    return null;
  }, [active, activeHand, impactPreviewIndex, impactPreviewTarget, screen, state]);

  useEffect(() => {
    if (!isMobileLayout) return;
    if (!hoveredImpactPreview) return;
    setMobileSecondarySection("inspect");
  }, [hoveredImpactPreview, isMobileLayout]);

  const coachHints = useMemo(() => {
    if (screen !== "GAME") return [];
    return getCoachHints(state);
  }, [screen, state]);

  const usedKeys = useMemo(
    () => ({
      0: usedAbilityKeys(state.players[0]),
      1: usedAbilityKeys(state.players[1]),
    }),
    [state],
  );

  function resolveSeed() {
    const trimmed = seedInput.trim();
    if (!trimmed) return Date.now();
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }


  useEffect(() => {
    if (activeProfileId !== GUEST_ID && p0ProfileId === GUEST_ID) {
      setP0ProfileId(activeProfileId);
    }
  }, [activeProfileId, p0ProfileId]);
  const activeProfile = useMemo(
    () => profiles.find((profile) => profile.id === activeProfileId) ?? null,
    [activeProfileId, profiles],
  );

  const selectedLoginProfile = useMemo(
    () => profiles.find((profile) => profile.id === selectedLoginProfileId) ?? null,
    [profiles, selectedLoginProfileId],
  );

  async function handlePinSubmit(pin: string) {
    if (!selectedLoginProfileId) {
      setAuthError("Select a profile first.");
      return;
    }
    const ok = await verifyProfilePin(selectedLoginProfileId, pin, rememberMe);
    if (!ok) {
      setAuthError("Invalid PIN.");
      return;
    }
    setAuthError(null);
    setActiveProfileId(selectedLoginProfileId);
    setP0ProfileId(selectedLoginProfileId);
    setPinModalOpen(false);
    void exitSplashToLobby("pin login");
  }

  async function handleRegisterSubmit(name: string, pin: string) {
    try {
      const profile = await registerProfile(name, pin, rememberMe);
      const nextProfiles = loadProfiles();
      setProfiles(nextProfiles);
      setSelectedLoginProfileId(profile.id);
      setActiveProfileId(profile.id);
      setP0ProfileId(profile.id);
      setAuthError(null);
      setRegisterModalOpen(false);
      void exitSplashToLobby("register profile");
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Unable to register profile.");
    }
  }

  function dispatchWithLog(action: Action): boolean {
    void attemptAudioUnlock("game action");
    if (isPreviewMode) {
      pushToast({
        id: `preview-blocked-${Date.now()}`,
        tone: "warn",
        title: "Preview mode active",
        detail: "Resume live play before taking actions.",
        at: Date.now(),
      });
      return false;
    }
    const before = state;
    const intent = toActionIntent(action);
    if (intent) {
      const validation = validateIntent(before, intent, validationCtx);
      if (!validation.ok) {
        pushToast({
          id: `invalid-action-${Date.now()}`,
          tone: "warn",
          title: "Action blocked",
          detail: validation.reason,
          at: Date.now(),
        });
        playSfx("error", { volumeMul: 0.75 });
        return false;
      }
    }
    const computedNext = reducer(before, action);
    setLastAction(action);
    setHistory((prev) => {
      const nextPresent = prev.present === before ? computedNext : reducer(prev.present, action);
      if (nextPresent === prev.present) return prev;
      if (action.type === "NEW_GAME") {
        return { past: [], present: nextPresent, future: [] };
      }
      if (!shouldRecordHistory(action)) {
        return { ...prev, present: nextPresent, future: [] };
      }
      return pushHistory(prev, nextPresent, HISTORY_LIMIT);
    });

    if (computedNext === before) return false;
    if (action.type === "NEW_GAME") {
      initialStateRef.current = structuredClone(computedNext);
      setActionLog([]);
      replayEntryCounterRef.current = 0;
      setReplayImportBundle(null);
      return true;
    }
    if (!shouldRecordReplay(action)) return true;
    switch (action.type) {
      case "PLAY_TERRAFORM":
      case "PLAY_COLONIZE":
        audioTrace("trigger playSfx orbPlace from action");
        playSfx("orbPlace");
        break;
      case "PLAY_IMPACT":
        audioTrace("trigger playSfx impactCast from action");
        playSfx("impactCast", { volumeMul: 0.95 });
        break;
      case "DRAW_2":
      case "GAS_REDRAW":
        audioTrace("trigger playSfx draw from action");
        playSfx("draw", { volumeMul: 0.75 });
        break;
      case "END_PLAY":
        audioTrace("trigger playSfx endPlay from action");
        playSfx("endPlay");
        break;
      case "ADVANCE":
        audioTrace("trigger playSfx endPlay(advance) from action");
        playSfx("endPlay", { volumeMul: 0.85 });
        break;
      default:
        break;
    }

    const result = getDrawResult(action, before, computedNext, before.active);
    const entry: ReplayEntryV1 = {
      v: 1,
      id: `${Date.now()}-${replayEntryCounterRef.current++}`,
      at: Date.now(),
      player: before.active,
      type: action.type,
      payload: actionPayload(action),
      ...(result ? { result } : {}),
    };
    setActionLog((prev) => [...prev, entry]);
    return true;
  }

  function startGame(options?: { vsComputer?: boolean; setupConfig?: SetupConfig }) {
    void attemptAudioUnlock("game action");
    const setupConfig = options?.setupConfig;
    if (!canStartConfigured) {
      pushToast({
        id: `profiles-required-${Date.now()}`,
        tone: "warn",
        title: "Select player profiles first.",
        at: Date.now(),
      });
      return;
    }
    localStorage.setItem("po_last_p0_profile_v1", p0ProfileId);
    localStorage.setItem("po_last_p1_profile_v1", p1ProfileId);
    const resolved = setupConfig
      ? normalizeSetupConfig(setupConfig)
      : normalizeSetupConfig({
          mode: playVsComputer ? "CPU" : "HOTSEAT",
          handSize: setupHandSize,
          coreSize: setupCoreSize,
          coreP0: p0Core,
          coreP1: p1Core,
          seed: resolveSeed(),
          aiPersonality,
          aiSpeed,
          density: compactMode ? "compact" : "cozy",
        });
    resetTransientUi();
    const seed = resolved.seed;
    const vsComputer = options?.vsComputer ?? resolved.mode === "CPU";
    setP0Core(resolved.coreP0);
    setP1Core(resolved.coreP1);
    setSetupHandSize(resolved.handSize);
    setSetupCoreSize(resolved.coreSize);
    setAiPersonality(resolved.aiPersonality);
    setAiSpeed(resolved.aiSpeed);
    setCompactMode(resolved.density === "compact");
    setSeedInput(String(seed));
    setIsDemoActive(false);
    setPlayVsComputer(vsComputer);
    setLastSetupConfig(resolved);
    setFeedbackPromptShown(false);
    dispatchWithLog({
      type: "NEW_GAME",
      mode: vsComputer ? "VS_AI" : mode,
      coreP0: resolved.coreP0,
      coreP1: resolved.coreP1,
      seed,
      handCap: resolved.handSize,
      coreSize: resolved.coreSize,
    });
    setScreen("GAME");
  }

  useEffect(() => {
    if (shareCfgAppliedRef.current || demoState || screen === "SPLASH") return;
    shareCfgAppliedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const encodedCfg = params.get("cfg");
    if (!encodedCfg) return;
    const decodedCfg = decodeSetupConfig(encodedCfg);
    if (!decodedCfg) return;

    setP0Core(decodedCfg.coreP0);
    setP1Core(decodedCfg.coreP1);
    setSetupHandSize(decodedCfg.handSize);
    setSetupCoreSize(decodedCfg.coreSize);
    setAiPersonality(decodedCfg.aiPersonality);
    setAiSpeed(decodedCfg.aiSpeed);
    setSeedInput(String(decodedCfg.seed));
    setPlayVsComputer(decodedCfg.mode === "CPU");
    setCompactMode(decodedCfg.density === "compact");
    setLastSetupConfig(decodedCfg);

    if (params.get("autostart") === "1") {
      startGame({ vsComputer: decodedCfg.mode === "CPU", setupConfig: decodedCfg });
      return;
    }
    setScreen("SETUP");
  }, [demoState, screen]);

  async function copyTextToClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const textArea = document.createElement("textarea");
      textArea.value = text;
      textArea.setAttribute("readonly", "");
      textArea.style.position = "fixed";
      textArea.style.opacity = "0";
      textArea.style.pointerEvents = "none";
      document.body.appendChild(textArea);
      textArea.select();
      let copied = false;
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(textArea);
      }
      return copied;
    }
  }

  function getCurrentSetupConfig(): SetupConfig {
    const parsedSeed = Number(seedInput);
    return normalizeSetupConfig({
      mode: playVsComputer ? "CPU" : "HOTSEAT",
      handSize: setupHandSize,
      coreSize: setupCoreSize,
      coreP0: p0Core,
      coreP1: p1Core,
      seed: Number.isFinite(parsedSeed) ? Math.trunc(parsedSeed) : DEFAULT_SETUP_CONFIG.seed,
      aiPersonality,
      aiSpeed,
      density: compactMode ? "compact" : "cozy",
    });
  }

  async function handleCopySetupLink(options?: { autostart?: boolean }) {
    const cfg = getCurrentSetupConfig();
    const shareUrl = buildShareUrl(cfg, options);
    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      pushToast({
        id: `copy-setup-link-${Date.now()}`,
        tone: "good",
        title: "Setup link copied.",
        at: Date.now(),
      });
      return;
    }
    pushToast({
      id: `copy-setup-link-failed-${Date.now()}`,
      tone: "warn",
      title: "Copy failed.",
      detail: "Clipboard unavailable.",
      at: Date.now(),
    });
  }

  async function handleCopyLastSetupLink(options?: { autostart?: boolean }) {
    const cfg = lastSetupConfig;
    if (!cfg) {
      pushToast({
        id: `copy-last-setup-link-missing-${Date.now()}`,
        tone: "warn",
        title: "Setup link unavailable.",
        detail: "No setup config is available for this match.",
        at: Date.now(),
      });
      return;
    }
    const shareUrl = buildShareUrl(cfg, options);
    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      pushToast({
        id: `copy-last-setup-link-${Date.now()}`,
        tone: "good",
        title: "Setup link copied.",
        at: Date.now(),
      });
      return;
    }
    pushToast({
      id: `copy-last-setup-link-failed-${Date.now()}`,
      tone: "warn",
      title: "Copy failed.",
      detail: "Clipboard unavailable.",
      at: Date.now(),
    });
  }

  function handleQuickMatchHotseat() {
    startGame({ vsComputer: false });
  }

  function handleQuickMatchVsCpu() {
    setAiPersonality("BALANCED");
    setAiSpeed("NORMAL");
    startGame({ vsComputer: true });
  }

  function handleJumpToHistoryIndex(index: number) {
    if (index < 0 || index >= actionLog.length) return;
    setPreviewIndex(index);
  }

  function handleJumpToHistoryStart() {
    setPreviewIndex(-1);
  }

  function handleJumpToHistoryLatest() {
    if (actionLog.length === 0) {
      setPreviewIndex(null);
      return;
    }
    setPreviewIndex(actionLog.length - 1);
  }

  function handleExitPreviewMode() {
    setPreviewIndex(null);
  }

  function handleLoadDemoState() {
    const snapshot = structuredClone(DEMO_STATE_V1);
    resetTransientUi();
    setHistory({ past: [], present: snapshot, future: [] });
    setSeedInput(String(snapshot.seed));
    setActionLog(structuredClone(DEMO_REPLAY_LOG_V1));
    setArenaEvent(structuredClone(DEMO_ARENA_EVENT_V1));
    setFlashState({
      target: DEMO_FLASH_STATE_V1.target,
      slots: [...DEMO_FLASH_STATE_V1.slots],
      fxImpact: DEMO_FLASH_STATE_V1.fxImpact,
      until: Date.now() + 60_000,
    });
    setIsHistoryOpen(false);
    setTutorialOpen(false);
    setTutorialIndex(0);
    setTutorialMode("GUIDED");
    initialStateRef.current = structuredClone(snapshot);
    autosaveStateRef.current = snapshot;
    autosaveAtRef.current = Date.now();
    setIsDemoActive(true);
    setScreen("GAME");
    pushToast({
      id: `demo-load-${Date.now()}`,
      tone: "good",
      title: "Demo state loaded.",
      at: Date.now(),
    });
  }

  const menuOpen = gameMenuOpen || viewMenuOpen || helpMenuOpen || profileMenuOpen;
  const uiOverlayOpen =
    menuOpen ||
    exportOpen ||
    importOpen ||
    replayExportOpen ||
    replayImportOpen ||
    tutorialOpen ||
    showHowTo ||
    shortcutsOpen ||
    settingsOpen ||
    isPreviewMode;
  const handoffBlocked =
    menuOpen ||
    exportOpen ||
    importOpen ||
    replayExportOpen ||
    replayImportOpen ||
    tutorialOpen ||
    showHowTo ||
    shortcutsOpen ||
    settingsOpen ||
    isHistoryOpen;

  const aiConfig: AiConfig = {
    enabled: playVsComputer && !aiPaused && !isDemoActive,
    player: 1,
    difficulty: aiDifficulty,
    speed: aiSpeed,
    personality: aiPersonality,
  };


  const playtestMode = useMemo(() => new URLSearchParams(window.location.search).get("playtest") === "1", []);

  function getReplayDigestHash(): string | undefined {
    try {
      const bundle = replayImportBundle ?? buildReplayBundle();
      if (!bundle) return undefined;
      const replayed = replayFromStart(bundle, reducer);
      return digestState(replayed).hash;
    } catch {
      return undefined;
    }
  }

  function createReportText(feedback?: FeedbackAnswers): string {
    const bundle = buildReportBundle({
      state,
      settings,
      feedback,
      matchCode: exportMatchCode(state),
      replayBundle: buildReplayBundle(),
      buildTime: typeof import.meta.env.VITE_BUILD_TIME === "string" ? import.meta.env.VITE_BUILD_TIME : undefined,
    });
    const replayedDigest = getReplayDigestHash();
    if (replayedDigest) {
      bundle.digests = { ...bundle.digests, replayed: replayedDigest };
    }
    return reportBundleToText(bundle);
  }

  async function handleCopyReportBundle(feedback?: FeedbackAnswers) {
    const text = createReportText(feedback);
    const copied = await copyReportBundleToClipboard(text);
    if (copied) {
      pushToast({
        id: `report-copy-${Date.now()}`,
        tone: "good",
        title: "Copied.",
        detail: feedback ? "Paste it into Discord/email." : "Report bundle copied.",
        at: Date.now(),
      });
      return;
    }
    pushToast({
      id: `report-copy-failed-${Date.now()}`,
      tone: "warn",
      title: "Copy failed.",
      detail: "Clipboard unavailable.",
      at: Date.now(),
    });
  }

  function handleDownloadReportBundle() {
    const text = createReportText();
    downloadTextFile(`primordial-orbs-report-${Date.now()}.txt`, text);
    pushToast({
      id: `report-download-${Date.now()}`,
      tone: "good",
      title: "Report bundle downloaded.",
      at: Date.now(),
    });
  }

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    uiOverlayRef.current = uiOverlayOpen;
  }, [uiOverlayOpen]);


  useEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = settings.reduceMotion ? "reduced" : "full";
  }, [settings.reduceMotion]);

  useEffect(() => {
    initAudio();
    return subscribeAudioDebugSnapshot((snapshot) => {
      audioSnapshotRef.current = snapshot;
      setAudioDebugSnapshot(snapshot);
      if (AUDIO_DEV) {
        console.debug("[audio] snapshot", snapshot);
      }
    });
  }, []);

  useEffect(() => {
    audioTrace("settings applied", settings);
    setMasterMuted(settings.masterMuted);
    setSfxEnabled(settings.sfxEnabled);
    setSfxVolume(settings.sfxVolume);
    setAmbientVolume(settings.ambientVolume);
    setAmbientEnabled(settings.ambientEnabled);
  }, [settings.ambientEnabled, settings.ambientVolume, settings.masterMuted, settings.sfxEnabled, settings.sfxVolume]);

  useEffect(() => {
    if (!audioDebugSnapshot.locked) {
      setAudioHint(null);
    }
  }, [audioDebugSnapshot.locked]);

  useEffect(() => {
    if (audioDebugSnapshot.unlocked) return;
    const unlock = (event: Event) => {
      if (audioSnapshotRef.current.unlocked) return;
      const eventType = event.type;
      void attemptAudioUnlock(`global:${eventType}`);
    };
    document.addEventListener("pointerdown", unlock, { capture: true });
    document.addEventListener("click", unlock, { capture: true });
    document.addEventListener("touchstart", unlock, { capture: true });
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("click", unlock);
    window.addEventListener("touchstart", unlock);
    return () => {
      document.removeEventListener("pointerdown", unlock, { capture: true });
      document.removeEventListener("click", unlock, { capture: true });
      document.removeEventListener("touchstart", unlock, { capture: true });
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("click", unlock);
      window.removeEventListener("touchstart", unlock);
    };
  }, [attemptAudioUnlock, audioDebugSnapshot.unlocked]);

  useEffect(() => {
    if (screen !== "SPLASH") return;
    if (!audioDebugSnapshot.unlocked) return;
    playMusic("splashTheme");
  }, [audioDebugSnapshot.unlocked, playMusic, screen]);

  useEffect(() => {
    aiConfigRef.current = aiConfig;
  }, [aiConfig]);

  const aiAbilitiesEnabled = useCallback((snapshot: GameState, p: 0 | 1) => {
    const until = snapshot.players[p].abilities.disabled_until_turn;
    return until === undefined || snapshot.turn > until;
  }, []);

  const dispatchIntent = useCallback(
    (intent: ActionIntent) => {
      const snapshot = stateRef.current;
      const ctx = {
        activePlayer: snapshot.active,
        playsRemaining: snapshot.counters.playsRemaining,
        impactsRemaining: snapshot.counters.impactsRemaining,
        abilitiesEnabled: (p: 0 | 1) => aiAbilitiesEnabled(snapshot, p),
        handSizeLimit: snapshot.handCap ?? 3,
        hasUndoHistory: history.past.length > 0 && mode === "LOCAL_2P" && snapshot.phase !== "GAME_OVER",
      };
      const check = validateIntent(snapshot, intent, ctx);
      if (!check.ok) {
        return false;
      }
      const action = intentToAction(intent);
      if (!action) return false;
      dispatchWithLog(action);
      return true;
    },
    [aiAbilitiesEnabled, history.past.length, mode],
  );

  useEffect(() => {
    aiRunnerRef.current = createAiRunner({
      ai: aiConfigRef.current,
      dispatchIntent,
      validateIntent,
      getState: () => stateRef.current,
      uiOverlayOpen: () => uiOverlayRef.current,
      isGameOver: () => stateRef.current.phase === "GAME_OVER",
    });
    return () => {
      aiRunnerRef.current?.cancel();
      aiRunnerRef.current = null;
    };
  }, [dispatchIntent]);

  useEffect(() => {
    if (!playVsComputer) {
      aiRunnerRef.current?.cancel();
      return;
    }
    if (screen !== "GAME") {
      aiRunnerRef.current?.cancel();
      return;
    }
    if (state.phase === "GAME_OVER" || uiOverlayOpen || state.active !== aiConfig.player) {
      aiRunnerRef.current?.cancel();
      return;
    }
    aiRunnerRef.current?.startTurn();
    return () => {
      aiRunnerRef.current?.cancel();
    };
  }, [aiConfig.player, playVsComputer, screen, state.active, state.phase, uiOverlayOpen]);

  const closeMenus = useCallback(() => {
    setGameMenuOpen(false);
    setViewMenuOpen(false);
    setHelpMenuOpen(false);
    setProfileMenuOpen(false);
  }, []);

  const toggleMenu = useCallback((menu: "game" | "view" | "help" | "profile") => {
    void attemptAudioUnlock(`menu:${menu}`);
    setGameMenuOpen((prev) => (menu === "game" ? !prev : false));
    setViewMenuOpen((prev) => (menu === "view" ? !prev : false));
    setHelpMenuOpen((prev) => (menu === "help" ? !prev : false));
    setProfileMenuOpen((prev) => (menu === "profile" ? !prev : false));
  }, [attemptAudioUnlock]);

  const menuAction = useCallback(
    (action: () => void) => () => {
      void attemptAudioUnlock("menu:action");
      playSfx("click", { volumeMul: 0.7 });
      action();
      closeMenus();
    },
    [attemptAudioUnlock, closeMenus]
  );

  const shortcutContext = useMemo<ShortcutContext>(
    () => ({
      canDraw,
      canEndPlay,
      canAdvance,
      canUndo,
      uiOverlayOpen,
      menuOpen,
      closeMenus,
      toggleLog: () => setIsHistoryOpen((prev) => !prev),
      openTutorial: handleOpenTutorial,
      clearSelection: clearSelectionAndOverlays,
      onDraw: handleDraw2,
      onEndPlay: handleEndPlay,
      onAdvance: handleAdvance,
      onUndo: handleUndo,
    }),
    [
      canAdvance,
      canDraw,
      canEndPlay,
      canUndo,
      clearSelectionAndOverlays,
      closeMenus,
      handleAdvance,
      handleDraw2,
      handleEndPlay,
      handleOpenTutorial,
      handleUndo,
      menuOpen,
      uiOverlayOpen,
    ]
  );

  useEffect(() => {
    if (screen !== "GAME") return;
    const onKeyDown = (e: KeyboardEvent) => handleKeyDown(e, shortcutContext);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [screen, shortcutContext]);

  useEffect(() => {
    if (screen !== "GAME") {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      return;
    }
    if (autosaveStateRef.current === state) {
      return;
    }
    const now = Date.now();
    const elapsed = now - autosaveAtRef.current;
    const saveNow = (next: GameState) => {
      const result = saveToLocalStorage(next);
      if (result.ok) {
        autosaveAtRef.current = Date.now();
        autosaveStateRef.current = next;
      }
    };
    if (elapsed >= 2000) {
      saveNow(state);
      return;
    }
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    const delay = Math.max(0, 2000 - elapsed);
    autosaveTimerRef.current = window.setTimeout(() => {
      saveNow(state);
      autosaveTimerRef.current = null;
    }, delay);
  }, [screen, state]);

  useEffect(() => {
    if (!allowAutoFocus) {
      prevPhaseRef.current = state.phase;
      return;
    }
    if (state.phase === "PLAY" && playsRemaining === 0 && impactsRemaining === 0) {
      endPlayRef.current?.focus();
    }
    const prevPhase = prevPhaseRef.current;
    if (prevPhase !== state.phase) {
      if (prevPhase === "PLAY" && (state.phase === "RESOLVE" || state.phase === "CHECK_WIN")) {
        advanceRef.current?.focus();
      }
    }
    prevPhaseRef.current = state.phase;
  }, [allowAutoFocus, impactsRemaining, playsRemaining, state.phase]);

  useEffect(() => {
    if (screen !== "GAME" || lastAction?.type === "NEW_GAME") {
      prevActiveRef.current = state.active;
      return;
    }
    const prev = prevActiveRef.current;
    if (prev !== state.active && !handoffBlocked) {
      setTurnHandoff({ open: true, player: state.active });
    }
    prevActiveRef.current = state.active;
  }, [handoffBlocked, lastAction, screen, state.active]);


  useEffect(() => {
    if (screen !== "GAME") return;
    if (state.phase !== "GAME_OVER") return;
    if (feedbackPromptShown) return;
    setPlaytestFeedbackOpen(true);
    setFeedbackPromptShown(true);
  }, [feedbackPromptShown, screen, state.phase]);

  useEffect(() => {
    const prev = prevGamePhaseForSfxRef.current;
    if (screen === "GAME" && prev !== "GAME_OVER" && state.phase === "GAME_OVER") {
      if (state.winner === 0) playSfx("endPlay", { volumeMul: 0.9 });
      if (state.winner === 1) playSfx("endPlay", { volumeMul: 0.9 });
    }
    prevGamePhaseForSfxRef.current = state.phase;
  }, [screen, state.phase, state.winner]);

  useEffect(() => {
    if (state.phase !== "GAME_OVER") {
      setPlaytestFeedbackOpen(false);
    }
  }, [state.phase]);

  const canStartConfigured = playVsComputer ? Boolean(p0ProfileId) : Boolean(p0ProfileId && p1ProfileId);
  const networkStatusLabel = isSupabaseConfigured && backendStatus !== "unreachable" ? "Available" : "Unavailable";

  const recordedMatchRef = useRef<string | null>(null);
  useEffect(() => {
    if (screen !== "GAME" || state.phase !== "GAME_OVER" || state.winner === undefined) return;
    const id = `${state.seed}-${state.turn}-${state.winner}`;
    if (recordedMatchRef.current === id) return;
    recordedMatchRef.current = id;
    const result: MatchResult = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ts: Date.now(),
      version: packageJson.version,
      mode: playVsComputer ? "CPU" : "HOTSEAT",
      p0ProfileId,
      p1ProfileId: playVsComputer ? CPU_ID : p1ProfileId,
      ...(playVsComputer ? { cpuPersonality: aiPersonality } : {}),
      winnerPlayer: state.winner,
      turns: state.turn,
      setup: {
        p0Core,
        p1Core,
        p0Size: "MEDIUM",
        p1Size: "MEDIUM",
        setupStyle: compactMode ? "compact" : "cozy",
      },
    };
    setMatches(appendMatchResult(result));
  }, [aiPersonality, compactMode, p0Core, p0ProfileId, p1Core, p1ProfileId, playVsComputer, screen, state.phase, state.seed, state.turn, state.winner]);


  if (screen === "SPLASH") {
    return (
      <>
        <div className="app-shell" style={{ minHeight: "100vh" }}>
          <div style={{ ...containerStyle, display: "flex", flexDirection: "column", minHeight: "100%", gap: 8 }}>
            <AppTopHeader
              title="Primordial Orbs"
              subtitle="Welcome"
              coachEnabled={coachEnabled}
              onCoachEnabledChange={setCoachEnabled}
              networkStatusLabel={networkStatusLabel}
              musicEnabled={settings.ambientEnabled}
              onToggleMusic={() => updateSettings({ ...settings, ambientEnabled: !settings.ambientEnabled })}
            />
            <SplashLoginScreen
              logoUrl={logoUrl}
              profiles={profiles}
              selectedProfileId={selectedLoginProfileId}
              loginDisabled={!selectedLoginProfileId}
              onProfileChange={(profileId) => {
                setSelectedLoginProfileId(profileId);
                setAuthError(null);
              }}
              onLogin={() => {
                setAuthError(null);
                setPinModalOpen(true);
              }}
              onRegister={() => {
                setAuthError(null);
                setRegisterModalOpen(true);
              }}
              rememberMe={rememberMe}
              onRememberMeChange={setRememberMe}
              showEnableMusic={audioDebugSnapshot.locked}
              onEnableMusic={() => {
                void attemptAudioUnlock("splash-enable-button");
              }}
              onContinue={() => {
                setGuestSession();
                setActiveProfileId(GUEST_ID);
                setP0ProfileId(GUEST_ID);
                void exitSplashToLobby("continue as guest");
              }}
            />
          </div>
        </div>
        <PinPromptModal
          open={pinModalOpen}
          profileName={selectedLoginProfile?.name ?? "Selected Profile"}
          error={authError}
          rememberMe={rememberMe}
          onRememberMeChange={setRememberMe}
          onClose={() => {
            setPinModalOpen(false);
            setAuthError(null);
          }}
          onSubmit={handlePinSubmit}
        />
        <RegisterProfileModal
          open={registerModalOpen}
          error={authError}
          rememberMe={rememberMe}
          onRememberMeChange={setRememberMe}
          onClose={() => {
            setRegisterModalOpen(false);
            setAuthError(null);
          }}
          onSubmit={handleRegisterSubmit}
        />
      </>
    );
  }

  if (screen === "SETUP") {
    const matchModeLabel = playVsComputer ? "vs Computer" : "Local Hotseat";
    return (
      <div className="app-shell lobby-shell setup-shell">
        <div className="setup-cosmic-layer" aria-hidden="true">
          <span className="setup-star setup-star--one" />
          <span className="setup-star setup-star--two" />
          <span className="setup-star setup-star--three" />
          <span className="setup-star setup-star--four" />
          <span className="setup-star setup-star--five" />
          <span className="setup-star setup-star--six" />
        </div>
        <div data-testid="screen-setup" style={containerStyle} className="setup-screen">
          <AppTopHeader
            title="Primordial Orbs"
            subtitle="Match Lobby"
            onBack={() => setScreen("SPLASH")}
            coachEnabled={coachEnabled}
            onCoachEnabledChange={setCoachEnabled}
            networkStatusLabel={networkStatusLabel}
            musicEnabled={settings.ambientEnabled}
            onToggleMusic={() => updateSettings({ ...settings, ambientEnabled: !settings.ambientEnabled })}
          />

          <div className="setup-lobby-layout">
            <div className="setup-card">
            <h3 style={{ marginTop: 0 }}>Game Mode</h3>
            <div className="setup-option-grid setup-option-grid--two">
              <button
                type="button"
                data-testid="setup-mode-hotseat"
                className={`setup-option-card ${!playVsComputer ? "is-selected" : ""}`}
                onClick={() => setPlayVsComputer(false)}
              >
                <span className="setup-option-card__title">Local Hotseat</span>
                <span className="setup-option-card__meta">2 players on one device</span>
              </button>
              <button
                type="button"
                data-testid="setup-mode-cpu"
                className={`setup-option-card ${playVsComputer ? "is-selected" : ""}`}
                onClick={() => setPlayVsComputer(true)}
              >
                <span className="setup-option-card__title">vs Computer</span>
                <span className="setup-option-card__meta">Solo match against AI</span>
              </button>
            </div>

            <h3>Players</h3>
            <div className="setup-profile-box">
              <div className="setup-player-grid">
                <ProfilePicker
                  className="setup-player-field"
                  label="Player 1 Profile"
                  profiles={profiles}
                  value={p0ProfileId}
                  onChange={(profileId) => {
                    setP0ProfileId(profileId);
                    localStorage.setItem("po_last_p0_profile_v1", profileId);
                  }}
                />
                {!playVsComputer && (
                  <ProfilePicker
                    className="setup-player-field"
                    label="Player 2 Profile"
                    profiles={profiles}
                    value={p1ProfileId}
                    onChange={(profileId) => {
                      setP1ProfileId(profileId);
                      localStorage.setItem("po_last_p1_profile_v1", profileId);
                    }}
                  />
                )}
              </div>
              {playVsComputer && <div className="setup-muted">Player 2 is controlled by CPU.</div>}
              {!playVsComputer && p0ProfileId === p1ProfileId && p0ProfileId !== GUEST_ID && (
                <div style={{ marginTop: 8, fontSize: 12, color: "#92400e" }}>
                  Both players are using the same profile—stats will mix.
                </div>
              )}
            </div>

            {playVsComputer && (
              <>
                <h3>Difficulty</h3>
                <div className="setup-option-grid setup-option-grid--three">
                  {[
                    { value: "EASY", label: "Easy", desc: "Relaxed pace" },
                    { value: "NORMAL", label: "Normal", desc: "Balanced challenge" },
                    { value: "HARD", label: "Hard", desc: "Aggressive AI" },
                  ].map((difficulty) => (
                    <button
                      type="button"
                      key={difficulty.value}
                      data-testid={`setup-difficulty-${difficulty.value.toLowerCase()}`}
                      className={`setup-option-card ${aiDifficulty === difficulty.value ? "is-selected" : ""}`}
                      onClick={() => setAiDifficulty(difficulty.value as AiConfig["difficulty"])}
                    >
                      <span className="setup-option-card__title">{difficulty.label}</span>
                      <span className="setup-option-card__meta">{difficulty.desc}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            <h3>Core Loadout</h3>
            <div className="setup-core-columns">
              <div>
                <div className="setup-section-label">Player 1 Core</div>
                <div className="setup-option-grid setup-option-grid--core">
                  {CORES.map((core) => (
                    <button
                      type="button"
                      key={`p0-${core}`}
                      className={`setup-option-card setup-option-card--compact ${p0Core === core ? "is-selected" : ""}`}
                      onClick={() => setP0Core(core)}
                    >
                      <span className="setup-option-card__title">{core}</span>
                    </button>
                  ))}
                </div>
                <CoreTooltip title="Player 1" core={p0Core} />
              </div>

              <div>
                <div className="setup-section-label">{playVsComputer ? "CPU Core" : "Player 2 Core"}</div>
                <div className="setup-option-grid setup-option-grid--core">
                  {CORES.map((core) => (
                    <button
                      type="button"
                      key={`p1-${core}`}
                      className={`setup-option-card setup-option-card--compact ${p1Core === core ? "is-selected" : ""}`}
                      onClick={() => setP1Core(core)}
                    >
                      <span className="setup-option-card__title">{core}</span>
                    </button>
                  ))}
                </div>
                <CoreTooltip title={playVsComputer ? "CPU" : "Player 2"} core={p1Core} />
              </div>
            </div>

            <details
              className="setup-advanced"
              data-testid="setup-advanced"
              open={setupAdvancedOpen}
              onToggle={(e) => setSetupAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>Advanced Options</summary>
              <div className="setup-advanced__content">
                <div className="setup-overview">
                  <div><b>Match Type:</b> {matchModeLabel}</div>
                  <div style={{ marginTop: 6 }}><b>Core Size:</b> {setupCoreSize} slots</div>
                  <div style={{ marginTop: 6 }}><b>Win:</b> 4 Colonization types</div>
                  <div style={{ marginTop: 6 }}><b>Turn:</b> Draw • Hand cap {setupHandSize} • Play 2 • Impact 1</div>
                </div>


                <div className="setup-ai-grid">
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ fontWeight: 600 }}>Hand Size</span>
                    <input type="number" min={2} max={7} value={setupHandSize} onChange={(e) => setSetupHandSize(Math.max(2, Math.min(7, Number(e.target.value) || 3)))} style={{ padding: 8, borderRadius: 8 }} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={{ fontWeight: 600 }}>Core Size</span>
                    <input type="number" min={MIN_PLANET_SLOTS} max={MAX_PLANET_SLOTS} value={setupCoreSize} onChange={(e) => setSetupCoreSize(normalizeSetupConfig({ coreSize: e.target.valueAsNumber }).coreSize)} style={{ padding: 8, borderRadius: 8 }} />
                  </label>
                </div>
                <div>
                  <div className="setup-section-label">Seed (for reproducible games)</div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      value={seedInput}
                      onChange={(e) => setSeedInput(e.target.value)}
                      placeholder="e.g. 12345"
                      style={{ flex: "1 1 180px", padding: 10, borderRadius: 10, border: "1px solid #bbb" }}
                    />
                    <button
                      type="button"
                      onClick={() => setSeedInput(String(Date.now()))}
                      style={{ padding: "10px 12px", borderRadius: 10 }}
                    >
                      Randomize
                    </button>
                  </div>
                  <div style={{ marginTop: 6, fontSize: 12, color: "#666" }}>Use the same seed to replay a game flow.</div>
                </div>

                {playVsComputer && (
                  <div className="setup-ai-grid">
                    <label style={{ display: "grid", gap: 6 }}>
                      <span style={{ fontWeight: 600 }}>AI Speed</span>
                      <select
                        value={aiSpeed}
                        onChange={(e) => setAiSpeed(e.target.value as AiConfig["speed"])}
                        style={{ padding: 8, borderRadius: 8 }}
                      >
                        <option value="FAST">Fast</option>
                        <option value="NORMAL">Normal</option>
                      </select>
                    </label>
                    <label style={{ display: "grid", gap: 6 }}>
                      <span style={{ fontWeight: 600 }}>Personality</span>
                      <select
                        value={aiPersonality}
                        onChange={(e) => setAiPersonality(e.target.value as AiPersonality)}
                        style={{ padding: 8, borderRadius: 8 }}
                      >
                        <option value="BALANCED">Balanced</option>
                        <option value="BUILDER">Builder</option>
                        <option value="AGGRESSIVE">Aggressive</option>
                      </select>
                    </label>
                  </div>
                )}

                <div className="setup-secondary-actions">
                  <button type="button" onClick={() => { void handleCopySetupLink(); }} style={{ padding: "10px 14px", borderRadius: 10 }}>
                    Copy Setup Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopySetupLink({ autostart: true });
                    }}
                    style={{ padding: "10px 14px", borderRadius: 10 }}
                  >
                    Copy Auto-Start Link
                  </button>
                  <button
                    onClick={() => { setP0Core(p1Core); setP1Core(p0Core); }}
                    style={{ padding: "10px 14px", borderRadius: 10 }}
                  >
                    Swap Cores
                  </button>
                  <button onClick={() => setShowHowTo(true)} style={{ padding: "10px 14px", borderRadius: 10 }}>
                    How to Play
                  </button>
                  <button type="button" onClick={openRulebook} style={{ padding: "10px 14px", borderRadius: 10 }}>
                    Read the full rulebook
                  </button>
                </div>
              </div>
            </details>

              <div className="setup-primary-actions" style={{ marginTop: 16 }}>
                <button data-testid="start-game" disabled={!canStartConfigured} onClick={() => startGame()} style={{ padding: "10px 14px", borderRadius: 10 }}>
                  Start Game
                </button>
                <button
                  type="button"
                  onClick={handleQuickMatchHotseat}
                  style={{ padding: "10px 14px", borderRadius: 10 }}
                  title="Starts a local hotseat match quickly with sensible default settings."
                  aria-label="Quick Match Hotseat: starts a local hotseat match with default settings"
                >
                  Quick Match (Hotseat)
                </button>
                <button
                  type="button"
                  onClick={handleQuickMatchVsCpu}
                  style={{ padding: "10px 14px", borderRadius: 10 }}
                  title="Starts a fast match against AI using sensible default settings."
                  aria-label="Quick Match vs CPU: starts a match against AI with default settings"
                >
                  Quick Match vs CPU
                </button>
              </div>
              <p className="setup-muted setup-quick-match-note">
                Quick Match (Hotseat) launches a local two-player game with default setup. Quick Match vs CPU uses similar defaults and seats Player 2 as AI.
              </p>
              {!canStartConfigured && (
                <div style={{ marginTop: 10, fontSize: 12, color: "#fca5a5" }}>
                  Select required player profiles before starting.
                </div>
              )}
            </div>
          </div>
          {showHowTo && <HowToOverlay onClose={() => setShowHowTo(false)} />}
        </div>
      </div>
    );
  }

  function clearSelection() {
    setSelected({ kind: "NONE" });
    setWaterSwapPick(null);
    setImpactTarget("OPPONENT");
  }

  function resetTransientUi() {
    clearSelection();
    setHoveredImpactIndex(null);
    setArenaEvent(null);
    setFlashState(null);
    setTurnHandoff(null);
    setPreviewIndex(null);
    pendingDiffRef.current = null;
  }

  function clearUiForLoad() {
    resetTransientUi();
    setShowHowTo(false);
    setTutorialOpen(false);
    setTutorialIndex(0);
    setTutorialMode("GUIDED");
    setIsHistoryOpen(false);
    setUiEvents([]);
    setArenaEvent(null);
    setFlashState(null);
    setWinCelebration(null);
    setCorePulse(null);
    setProgressPulse({ 0: null, 1: null });
    setLastAction(null);
    setLastActionEvent(null);
    setGameMenuOpen(false);
    setViewMenuOpen(false);
    setHelpMenuOpen(false);
    setShortcutsOpen(false);
    setSettingsOpen(false);
    setReplayExportOpen(false);
    setReplayImportOpen(false);
  }

  function applyLoadedState(payload: SavePayloadV1) {
    clearUiForLoad();
    setHistory({ past: [], present: payload.state, future: [] });
    setSeedInput(String(payload.state.seed));
    autosaveStateRef.current = payload.state;
    autosaveAtRef.current = Date.now();
    initialStateRef.current = structuredClone(payload.state);
    setActionLog([]);
    replayEntryCounterRef.current = 0;
    setReplayImportBundle(null);
  }

  function handleSaveNow() {
    const result = saveToLocalStorage(state);
    if (result.ok) {
      pushToast({
        id: `save-${Date.now()}`,
        tone: "good",
        title: "Saved.",
        at: Date.now(),
      });
    } else {
      pushToast({
        id: `save-error-${Date.now()}`,
        tone: "warn",
        title: "Save failed.",
        detail: result.error,
        at: Date.now(),
      });
    }
  }

  function handleLoadNow() {
    aiRunnerRef.current?.cancel();
    const result = loadFromLocalStorage();
    if (result.ok) {
      applyLoadedState(result.payload);
      setIsDemoActive(false);
      pushToast({
        id: `load-${Date.now()}`,
        tone: "good",
        title: "Loaded.",
        at: Date.now(),
      });
    } else {
      pushToast({
        id: `load-error-${Date.now()}`,
        tone: "warn",
        title: "Load failed.",
        detail: result.error,
        at: Date.now(),
      });
    }
  }

  function handleExportOpen() {
    setExportCode(exportMatchCode(state));
    setExportOpen(true);
  }

  async function handleCopyExport() {
    try {
      await navigator.clipboard.writeText(exportCode);
      pushToast({
        id: `copy-${Date.now()}`,
        tone: "good",
        title: "Code copied.",
        at: Date.now(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Clipboard unavailable.";
      pushToast({
        id: `copy-error-${Date.now()}`,
        tone: "warn",
        title: "Copy failed.",
        detail: message,
        at: Date.now(),
      });
    }
  }

  function handleImportValidate() {
    const result = importMatchCode(importCode);
    if (result.ok) {
      setImportPayload(result.payload);
      setImportError(null);
      return;
    }
    setImportPayload(null);
    setImportError(result.error);
  }

  function handleImportLoad() {
    const result = importMatchCode(importCode);
    if (result.ok) {
      applyLoadedState(result.payload);
      setIsDemoActive(false);
      setImportOpen(false);
      setImportCode("");
      setImportPayload(null);
      setImportError(null);
      pushToast({
        id: `import-${Date.now()}`,
        tone: "good",
        title: "Match code loaded.",
        at: Date.now(),
      });
    } else {
      setImportPayload(null);
      setImportError(result.error);
    }
  }

  function buildReplayBundle(): ReplayBundleV1 | null {
    const initial = initialStateRef.current ?? state;
    if (!initial) return null;
    return {
      v: 1,
      app: "primordial-orbs",
      createdAt: Date.now(),
      initial,
      entries: actionLog,
    };
  }

  function handleReplayExportOpen() {
    const bundle = buildReplayBundle();
    if (!bundle) {
      pushToast({
        id: `replay-export-missing-${Date.now()}`,
        tone: "warn",
        title: "Replay unavailable.",
        detail: "No initial state recorded yet.",
        at: Date.now(),
      });
      return;
    }
    setReplayExportCode(JSON.stringify(bundle, null, 2));
    setReplayExportOpen(true);
  }

  async function handleCopyReplayExport() {
    try {
      await navigator.clipboard.writeText(replayExportCode);
      pushToast({
        id: `replay-copy-${Date.now()}`,
        tone: "good",
        title: "Replay copied.",
        at: Date.now(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Clipboard unavailable.";
      pushToast({
        id: `replay-copy-error-${Date.now()}`,
        tone: "warn",
        title: "Replay copy failed.",
        detail: message,
        at: Date.now(),
      });
    }
  }

  function handleReplayImportValidate() {
    try {
      const parsed = JSON.parse(replayImportCode) as unknown;
      const result = validateReplayBundle(parsed);
      if (result.ok) {
        setReplayImportBundle(result.payload);
        setReplayImportError(null);
        return;
      }
      setReplayImportBundle(null);
      setReplayImportError(result.error);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid JSON.";
      setReplayImportBundle(null);
      setReplayImportError(message);
    }
  }

  function handleReplayImportLoad() {
    try {
      const parsed = JSON.parse(replayImportCode) as unknown;
      const result = validateReplayBundle(parsed);
      if (result.ok) {
        setReplayImportBundle(result.payload);
        setReplayImportError(null);
        setReplayImportOpen(false);
        setReplayImportCode("");
        pushToast({
          id: `replay-import-${Date.now()}`,
          tone: "good",
          title: "Replay loaded.",
          at: Date.now(),
        });
        return;
      }
      setReplayImportBundle(null);
      setReplayImportError(result.error);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid JSON.";
      setReplayImportBundle(null);
      setReplayImportError(message);
    }
  }

  function applyReplayState(replayed: GameState, bundle: ReplayBundleV1) {
    setIsDemoActive(false);
    setHistory({ past: [], present: replayed, future: [] });
    setSeedInput(String(replayed.seed));
    autosaveStateRef.current = replayed;
    autosaveAtRef.current = Date.now();
    initialStateRef.current = structuredClone(bundle.initial);
    setActionLog(bundle.entries);
  }

  function handleDeterminismReplaceState(replayed: GameState, bundle: ReplayBundleV1) {
    applyReplayState(replayed, bundle);
    pushToast({
      id: `determinism-replace-${Date.now()}`,
      tone: "good",
      title: "State replaced from replay.",
      detail: `Applied ${bundle.entries.length} replayed actions.`,
      at: Date.now(),
    });
  }

  function handleReplayFromStart() {
    aiRunnerRef.current?.cancel();
    const bundle = replayImportBundle ?? buildReplayBundle();
    if (!bundle) {
      pushToast({
        id: `replay-missing-${Date.now()}`,
        tone: "warn",
        title: "Replay unavailable.",
        detail: "No replay bundle loaded.",
        at: Date.now(),
      });
      return;
    }
    try {
      const replayed = replayFromStart(bundle, reducer);
      applyReplayState(replayed, bundle);
      const verified =
        replayImportBundle === null ? validateReplayMatchesCurrent(replayed, state) : null;
      pushToast({
        id: `replay-done-${Date.now()}`,
        tone: verified === false ? "warn" : "good",
        title: `Replayed ${bundle.entries.length} actions.`,
        detail:
          verified === null
            ? undefined
            : verified
              ? "Replay verified."
              : "Replay mismatch detected.",
        at: Date.now(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Replay failed.";
      pushToast({
        id: `replay-failed-${Date.now()}`,
        tone: "warn",
        title: "Replay failed.",
        detail: message,
        at: Date.now(),
      });
    }
  }

  function onClickHand(i: number, e: React.MouseEvent) {
    const orb = activeHand[i];
    if (!orb) return;

    // GAS passive: Shift-click any hand orb to redraw it (once per turn)
    if (e.shiftKey) {
      const redrawCheck = validateIntent(state, { type: "GAS_REDRAW", handIndex: i }, validationCtx);
      if (redrawCheck.ok) {
        const dispatched = dispatchWithLog({ type: "GAS_REDRAW", handIndex: i });
        if (!dispatched) return;
        emitActionEvent({ type: "GAS_REDRAW", at: Date.now(), player: active });
        clearSelection();
      }
      return;
    }

    // Selecting a hand orb exits water swap mode
    setWaterSwapPick(null);
    if (orb.kind === "IMPACT") {
      setImpactTarget("OPPONENT");
      if (!responsiveLayout.canHover) {
        setHoveredImpactIndex(i);
      }
      if (isMobileLayout) setMobileSecondarySection("inspect");
    }
    setSelected({ kind: "HAND", handIndex: i, orb });
    playSfx("click", { volumeMul: 0.8 });
  }

  function onClickSlot(slotIndex: number) {
    // WATER passive: when nothing selected from hand, allow swap by clicking two terraform slots
    if (canWaterSwap && selected.kind === "NONE") {
      if (waterSwapPick === null) {
        setWaterSwapPick(slotIndex);
      } else {
        const swapCheck = validateIntent(state, { type: "WATER_SWAP", a: waterSwapPick, b: slotIndex }, validationCtx);
        if (swapCheck.ok) {
          const dispatched = dispatchWithLog({ type: "WATER_SWAP", slotA: waterSwapPick, slotB: slotIndex });
          if (dispatched) {
            emitActionEvent({ type: "WATER_SWAP", at: Date.now(), player: active });
          }
        }
        setWaterSwapPick(null);
      }
      return;
    }

    if (selected.kind !== "HAND") return;

    const { handIndex, orb } = selected;

    if (orb.kind === "TERRAFORM") {
      const dispatched = dispatchWithLog({ type: "PLAY_TERRAFORM", handIndex, slotIndex });
      if (!dispatched) return;
      emitActionEvent({ type: "PLAY_TERRAFORM", at: Date.now(), player: active, terra: orb.t });
      const now = Date.now();
      pushUiEvent({ kind: "PLACE", at: now, player: active, slotIndex });
      setPlaceBurst({ player: active, slotIndex, at: now });
      clearSelection();
      return;
    }
    if (orb.kind === "COLONIZE") {
      const dispatched = dispatchWithLog({ type: "PLAY_COLONIZE", handIndex, slotIndex });
      if (!dispatched) return;
      emitActionEvent({ type: "PLAY_COLONIZE", at: Date.now(), player: active, colonize: orb.c });
      const now = Date.now();
      pushUiEvent({ kind: "PLACE", at: now, player: active, slotIndex });
      setPlaceBurst({ player: active, slotIndex, at: now });
      clearSelection();
      return;
    }
  }

  function onDiscardIndex(i: number) {
    const dispatched = dispatchWithLog({ type: "DISCARD_FROM_HAND", index: i });
    if (!dispatched) return;
    clearSelection();
  }

  function onPlaySelectedImpact() {
    if (selected.kind !== "HAND") return;
    if (selected.orb.kind !== "IMPACT") return;
    if (state.phase !== "PLAY") return;
    if (state.counters.playsRemaining <= 0 || state.counters.impactsRemaining <= 0) return;

    const target: 0 | 1 = impactTarget === "SELF" ? active : other;
    const now = Date.now();
    pendingDiffRef.current = beginPendingImpactDiff(state, selected.orb.i, active, target);
    setArenaEvent({
      kind: "IMPACT_CAST",
      at: now,
      impact: selected.orb.i,
      source: active,
      target,
    });
    const dispatched = dispatchWithLog({ type: "PLAY_IMPACT", handIndex: selected.handIndex, target });
    if (!dispatched) return;
    emitActionEvent({ type: "PLAY_IMPACT", at: Date.now(), player: active, impact: selected.orb.i, target });
    clearSelection();
  }

  function onCoachAction(hint: CoachHint) {
    if (hint.actionLabel === "Draw" && canDraw) {
      clearSelection();
      const dispatched = dispatchWithLog({ type: "DRAW_2" });
      if (!dispatched) return;
      emitActionEvent({ type: "DRAW_2", at: Date.now(), player: active });
      pushUiEvent({ kind: "DRAW", at: Date.now(), player: active });
    }
  }

  function handleNewGame() {
    aiRunnerRef.current?.cancel();
    resetTransientUi();
    const seed = resolveSeed();
    setSeedInput(String(seed));
    dispatchWithLog({
      type: "NEW_GAME",
      mode: playVsComputer ? "VS_AI" : "LOCAL_2P",
      coreP0: p0Core,
      coreP1: p1Core,
      seed,
    });
  }

  function handleDraw2() {
    clearSelection();
    const dispatched = dispatchWithLog({ type: "DRAW_2" });
    if (!dispatched) return;
    emitActionEvent({ type: "DRAW_2", at: Date.now(), player: active });
    pushUiEvent({ kind: "DRAW", at: Date.now(), player: active });
  }

  function handleEndPlay() {
    clearSelection();
    const dispatched = dispatchWithLog({ type: "END_PLAY" });
    if (!dispatched) return;
    emitActionEvent({ type: "END_PLAY", at: Date.now(), player: active });
  }

  function handleAdvance() {
    clearSelection();
    const dispatched = dispatchWithLog({ type: "ADVANCE" });
    if (!dispatched) return;
    emitActionEvent({ type: "ADVANCE", at: Date.now(), player: active });
  }

  function handleUndo() {
    aiRunnerRef.current?.cancel();
    clearSelection();
    const undoCheck = validateIntent(state, { type: "UNDO" }, validationCtx);
    if (!undoCheck.ok) {
      pushToast({
        id: `undo-blocked-${Date.now()}`,
        tone: "warn",
        title: "Undo unavailable",
        detail: undoCheck.reason,
        at: Date.now(),
      });
      playSfx("error", { volumeMul: 0.75 });
      return;
    }
    setHistory((prev) => undo(prev));
  }

  function handleOpenGuidedTutorial() {
    setTutorialMode("GUIDED");
    setTutorialIndex(0);
    setTutorialOpen(true);
  }

  function handleOpenTutorial() {
    setTutorialMode("MANUAL");
    setTutorialIndex(0);
    setTutorialOpen(true);
  }

  function clearSelectionAndOverlays() {
    clearSelection();
    setShowHowTo(false);
    setTutorialOpen(false);
    setIsHistoryOpen(false);
    setShortcutsOpen(false);
    setSettingsOpen(false);
  }



  function updateSettings(next: UserSettings) {
    const normalized: UserSettings = {
      masterMuted: Boolean(next.masterMuted),
      sfxEnabled: Boolean(next.sfxEnabled),
      sfxVolume: Math.min(1, Math.max(0, next.sfxVolume)),
      ambientEnabled: Boolean(next.ambientEnabled),
      ambientVolume: Math.min(1, Math.max(0, next.ambientVolume)),
      reduceMotion: next.reduceMotion,
    };
    setSettings(normalized);
    saveSettings(normalized);
  }

  function handleToggleDebugInfo() {
    setShowDebugInfo((prev) => {
      const next = !prev;
      window.localStorage.setItem("po_show_debug_info", next ? "1" : "0");
      return next;
    });
  }

  const topbarTitle = "Primordial Orbs";
  const gameOverLabel =
    state.phase === "GAME_OVER" ? `Winner: Player ${String((state.winner ?? 0) + 1)}` : null;
  const mobileCoreSpecial = state.players[active].planet.core;
  const mobileStatusSummary = state.phase === "PLAY"
    ? `${playsRemaining} plays • ${impactsRemaining} impacts`
    : `Phase: ${state.phase}`;
  const mobileCriticalStatus = !abilitiesEnabled(state, active)
    ? "Abilities disabled"
    : (state.phase === "GAME_OVER" ? gameOverLabel : null);

  const activeFlashSlots = flashState?.target === active ? flashState.slots : [];
  const otherFlashSlots = flashState?.target === other ? flashState.slots : [];
  const activeFlashFx = flashState?.target === active ? flashState.fxImpact ?? null : null;
  const otherFlashFx = flashState?.target === other ? flashState.fxImpact ?? null : null;
  const showPlayerZeroPanel = !isMobileLayout || displayActive === 0;
  const showPlayerOnePanel = !isMobileLayout || displayActive === 1;


  return (
    <GameErrorBoundary onReset={() => setScreen("SETUP")}>
      <div
        data-testid="screen-game"
        style={containerStyle}
        className="app-shell game-shell"
        data-density={compactMode ? "compact" : "comfortable"}
        data-viewport-mode={responsiveLayout.viewportMode}
        data-can-hover={responsiveLayout.canHover ? "true" : "false"}
        data-coarse-pointer={responsiveLayout.isCoarsePointer ? "true" : "false"}
        data-tablet-mode={isTabletLayout ? "true" : "false"}
      >
        <CriticalVignette
          criticalPlayer={criticalPlayer}
          criticalIntensity={criticalIntensity}
          endgamePulse={endgamePulse && !shotsMode}
        />
        <ToastStack />
        {winCelebration && <WinCelebration player={winCelebration.player} />}
        {turnHandoff && (
          <TurnHandoffOverlay
            open={turnHandoff.open}
            player={turnHandoff.player}
            viz={turnHandoff.player === 0 ? p0Viz : p1Viz}
            onDone={() => setTurnHandoff(null)}
          />
        )}
        <AppTopHeader
          title="Primordial Orbs"
          subtitle={`Turn ${state.turn} • ${state.phase}`}
          onBack={() => setScreen("SETUP")}
          coachEnabled={coachEnabled}
          onCoachEnabledChange={setCoachEnabled}
          networkStatusLabel={networkStatusLabel}
          musicEnabled={settings.ambientEnabled}
          onToggleMusic={() => updateSettings({ ...settings, ambientEnabled: !settings.ambientEnabled })}
        />
        <div className="game-topbar" data-testid="topbar" data-mobile={isMobileLayout ? "true" : "false"}>
          {isMobileLayout && (
            <>
              <div className="game-mobile-topbar" data-testid="mobile-topbar">
                <div className="game-mobile-topbar__title">{topbarTitle}</div>
                <div className="game-mobile-topbar__chips">
                  <span className="game-status-pill ui-chip">Turn {state.turn}</span>
                  <span className="game-status-pill ui-chip">{mobileCoreSpecial} Core</span>
                  <span className="game-status-pill ui-chip">{mobileStatusSummary}</span>
                  {mobileCriticalStatus && <span className="game-status-pill ui-chip ui-chip--warn">{mobileCriticalStatus}</span>}
                </div>
              </div>
              <div className="game-mobile-toolbar" data-testid="mobile-toolbar">
                <button type="button" className={`ui-btn ${mobileSecondarySection === "players" ? "ui-btn--primary" : "ui-btn--ghost"}`} onClick={() => setMobileSecondarySection("players")} aria-pressed={mobileSecondarySection === "players"}>Players</button>
                <button type="button" className={`ui-btn ${mobileSecondarySection === "history" ? "ui-btn--primary" : "ui-btn--ghost"}`} onClick={() => setMobileSecondarySection("history")} aria-pressed={mobileSecondarySection === "history"} aria-expanded={mobileSecondarySection === "history"} aria-controls="turn-history-panel">History</button>
                <button type="button" className={`ui-btn ${mobileSecondarySection === "piles" ? "ui-btn--primary" : "ui-btn--ghost"}`} onClick={() => setMobileSecondarySection("piles")} aria-pressed={mobileSecondarySection === "piles"}>Piles</button>
                <button type="button" className={`ui-btn ${mobileSecondarySection === "inspect" ? "ui-btn--primary" : "ui-btn--ghost"}`} onClick={() => setMobileSecondarySection("inspect")} aria-pressed={mobileSecondarySection === "inspect"}>Inspect</button>
              </div>
            </>
          )}
          <div className="game-topbar-left" data-desktop-only={isMobileLayout ? "false" : "true"}>
            <div className="game-topbar-title">{topbarTitle}</div>
            <div className="game-topbar-chipRow">
              {gameOverLabel && <span className="game-status-pill ui-chip">{gameOverLabel}</span>}
              {state.phase === "GAME_OVER" && (
                <button type="button" onClick={() => setStatsOpen(true)} style={{ padding: "4px 8px", borderRadius: 8 }}>
                  View Stats
                </button>
              )}
              {state.players[active].abilities.disabled_until_turn !== undefined && !abilitiesEnabled(state, active) && (
                <span className="game-status-pill ui-chip" title="Solar Flare">Abilities Disabled</span>
              )}
              {showDebugInfo && <span className="game-status-pill ui-chip">Network Status: {networkStatusLabel}</span>}
            </div>
          </div>

          <div className="game-topbar-right" data-desktop-only={isMobileLayout ? "false" : "true"}>
            <span className="game-status-pill ui-chip">Phase: {state.phase}</span>
            <span className="game-status-pill ui-chip">Turn: {state.turn}</span>
            {isPlayPhase && (
              <>
                <span
                  className={[
                    "game-status-pill",
                    playsRemaining === 0 ? "counter-zero" : playsRemaining === 1 ? "counter-low" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  Plays: {playsRemaining}
                </span>
                <span
                  className={[
                    "game-status-pill",
                    impactsRemaining === 0 ? "counter-zero" : impactsRemaining === 1 ? "counter-low" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  Impacts: {impactsRemaining}
                </span>
              </>
            )}
            <div className="game-topbar-menus">
              <MenuButton
                label="Game"
                testId="menu-game"
                open={gameMenuOpen}
                onToggle={() => toggleMenu("game")}
                onClose={closeMenus}
              >
                <div className="menuGroupLabel" role="presentation">Start & Session</div>
                <MenuItem onSelect={menuAction(handleNewGame)}>New Game</MenuItem>
                <MenuItem onSelect={menuAction(() => setScreen("SETUP"))}>Setup</MenuItem>
                <MenuItem
                  tone="danger"
                  onSelect={menuAction(() => {
                    clearSelection();
                    resetTransientUi();
                    setScreen("SETUP");
                  })}
                >
                  Quit Game
                </MenuItem>
                <div className="menuDivider" role="separator" aria-hidden="true" />
                <div className="menuGroupLabel" role="presentation">Save & Share</div>
                <MenuItem onSelect={menuAction(handleSaveNow)}>Save</MenuItem>
                <MenuItem onSelect={menuAction(handleLoadNow)}>Load</MenuItem>
                {isDev && <MenuItem onSelect={menuAction(handleLoadDemoState)}>Load Demo State</MenuItem>}
                {lastSetupConfig && (
                  <MenuItem onSelect={menuAction(() => { void handleCopyLastSetupLink(); })}>Copy Setup Link</MenuItem>
                )}
                <MenuItem onSelect={menuAction(handleExportOpen)}>Export Match Code</MenuItem>
                <MenuItem
                  onSelect={menuAction(() => {
                    setImportOpen(true);
                    setImportError(null);
                    setImportPayload(null);
                  })}
                >
                  Import Match Code
                </MenuItem>
                <div className="menuDivider" role="separator" aria-hidden="true" />
                <div className="menuGroupLabel" role="presentation">Replay & Reports</div>
                <MenuItem onSelect={menuAction(handleReplayExportOpen)}>Export Replay</MenuItem>
                <MenuItem
                  onSelect={menuAction(() => {
                    setReplayImportOpen(true);
                    setReplayImportError(null);
                    setReplayImportBundle(null);
                  })}
                >
                  Import Replay
                </MenuItem>
                <MenuItem onSelect={menuAction(handleReplayFromStart)}>Replay From Start</MenuItem>
                <MenuItem onSelect={menuAction(() => { void handleCopyReportBundle(); })}>Copy Report Bundle</MenuItem>
                <MenuItem onSelect={menuAction(handleDownloadReportBundle)}>Download Report Bundle (.txt)</MenuItem>
              </MenuButton>
              <MenuButton
                label={activeProfile ? `Profile: ${activeProfile.name}` : "Profile: Guest"}
                testId="menu-profile"
                open={profileMenuOpen}
                onToggle={() => toggleMenu("profile")}
                onClose={closeMenus}
              >
                <MenuItem onSelect={menuAction(() => setStatsOpen(true))}>Stats</MenuItem>
                {activeProfile ? (
                  <>
                    <MenuItem onSelect={menuAction(() => setScreen("SPLASH"))}>Switch Profile</MenuItem>
                    <MenuItem
                      onSelect={menuAction(() => {
                        lockSession();
                        setScreen("SPLASH");
                        setPinModalOpen(false);
                      })}
                    >
                      Lock
                    </MenuItem>
                    <MenuItem
                      tone="danger"
                      onSelect={menuAction(() => {
                        logout();
                        setActiveProfileId(GUEST_ID);
                        setScreen("SPLASH");
                      })}
                    >
                      Logout
                    </MenuItem>
                  </>
                ) : (
                  <MenuItem onSelect={menuAction(() => setScreen("SPLASH"))}>Sign in / Create Profile</MenuItem>
                )}
              </MenuButton>
              <MenuButton
                label="View"
                testId="menu-view"
                open={viewMenuOpen}
                onToggle={() => toggleMenu("view")}
                onClose={closeMenus}
              >
                <MenuItem onSelect={menuAction(() => setIsHistoryOpen((prev) => !prev))}>
                  {isHistoryOpen ? "Hide Turn History" : "Show Turn History"}
                </MenuItem>
                <MenuItem onSelect={menuAction(() => setCompactMode((prev) => !prev))}>
                  {compactMode ? "Comfortable Density" : "Compact Density"}
                </MenuItem>
                <MenuItem onSelect={menuAction(handleToggleDebugInfo)}>
                  {showDebugInfo ? "Hide Debug Info" : "Show Debug Info"}
                </MenuItem>
                {AUDIO_DEV && (
                  <MenuItem onSelect={menuAction(() => setSettingsOpen(true))}>
                    Audio Debug
                  </MenuItem>
                )}
                <MenuItem onSelect={menuAction(() => setSettingsOpen(true))}>Settings...</MenuItem>
                {playVsComputer && (
                  <MenuItem onSelect={menuAction(() => setAiPaused((prev) => !prev))}>
                    {aiPaused ? "Resume AI" : "Pause AI"}
                  </MenuItem>
                )}
                  {isDev && (
                  <>
                    <MenuItem onSelect={menuAction(() => setShowInspector((prev) => !prev))}>
                      {showInspector ? "Hide Inspector" : "Show Inspector"}
                    </MenuItem>
                    <MenuItem onSelect={menuAction(() => setShowDeterminismTools((prev) => !prev))}>
                      {showDeterminismTools ? "Hide Dev Tools" : "Dev Tools..."}
                    </MenuItem>
                  </>
                )}
              </MenuButton>
              <button
                type="button"
                className={`ui-btn ${isHistoryOpen ? "ui-btn--primary" : "ui-btn--ghost"}`}
                aria-expanded={isHistoryOpen}
                aria-controls="turn-history-panel"
                onClick={() => setIsHistoryOpen((prev) => !prev)}
              >
                History
              </button>
              <MenuButton
                label="Help"
                testId="menu-help"
                open={helpMenuOpen}
                onToggle={() => toggleMenu("help")}
                onClose={closeMenus}
              >
                <MenuItem onSelect={menuAction(handleOpenGuidedTutorial)}>Tutorial (Guided)</MenuItem>
                <MenuItem onSelect={menuAction(handleOpenTutorial)}>Tutorial (Manual)</MenuItem>
                <MenuItem onSelect={menuAction(() => setShowHowTo(true))}>How to Play</MenuItem>
                <MenuItem onSelect={menuAction(() => setShortcutsOpen(true))}>Keyboard Shortcuts</MenuItem>
                <MenuItem onSelect={menuAction(openRulebook)}>Rulebook</MenuItem>
              </MenuButton>
            </div>
          </div>
        </div>

        {playtestMode && (
          <div
            style={{
              position: "fixed",
              top: 64,
              right: 12,
              zIndex: 40,
              display: "flex",
              alignItems: "center",
              gap: 8,
              maxWidth: "min(92vw, 360px)",
              padding: "8px 10px",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              background: "rgba(255,255,255,0.95)",
              boxShadow: "0 4px 18px rgba(15,23,42,0.14)",
            }}
          >
            <span style={{ fontWeight: 700, fontSize: 12 }}>Playtest Build</span>
            <button type="button" onClick={() => { void handleCopyReportBundle(); }} style={{ padding: "6px 10px", borderRadius: 8 }}>
              Copy Report
            </button>
          </div>
        )}

        {exportOpen && (

          <div className="overlay-backdrop" role="dialog" aria-modal="true">
            <div className="overlay-panel" style={{ width: "min(720px, 95vw)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <h2 style={{ margin: 0 }}>Match Code</h2>
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    setExportCode("");
                  }}
                >
                  Close
                </button>
              </div>
              <p style={{ marginTop: 10 }}>
                Share this code to restore the current match.
              </p>
              <textarea
                readOnly
                value={exportCode}
                rows={6}
                style={{ width: "100%", padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
              />
              <div style={{ marginTop: 12, display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" onClick={handleCopyExport}>
                  Copy
                </button>
              </div>
            </div>
          </div>
        )}

        {importOpen && (
          <div className="overlay-backdrop" role="dialog" aria-modal="true">
            <div className="overlay-panel" style={{ width: "min(720px, 95vw)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <h2 style={{ margin: 0 }}>Import Match Code</h2>
                <button
                  type="button"
                  onClick={() => {
                    setImportOpen(false);
                    setImportCode("");
                    setImportError(null);
                    setImportPayload(null);
                  }}
                >
                  Close
                </button>
              </div>
              <p style={{ marginTop: 10 }}>
                Paste a match code to validate and load a saved game state.
              </p>
              <textarea
                value={importCode}
                onChange={(event) => {
                  setImportCode(event.target.value);
                  setImportError(null);
                  setImportPayload(null);
                }}
                rows={6}
                placeholder="Paste match code here"
                style={{ width: "100%", padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
              />
              {importError && (
                <div style={{ marginTop: 8, color: "#b3261e", fontSize: 13 }}>
                  {importError}
                </div>
              )}
              {importPayload && !importError && (
                <div style={{ marginTop: 8, color: "#1b5e20", fontSize: 13 }}>
                  Code valid. Created {new Date(importPayload.createdAt).toLocaleString()}.
                </div>
              )}
              <div style={{ marginTop: 12, display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" onClick={handleImportValidate}>
                  Validate
                </button>
                <button type="button" onClick={handleImportLoad}>
                  Load
                </button>
              </div>
            </div>
          </div>
        )}

        {replayExportOpen && (
          <div className="overlay-backdrop" role="dialog" aria-modal="true">
            <div className="overlay-panel" style={{ width: "min(720px, 95vw)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <h2 style={{ margin: 0 }}>Replay Bundle</h2>
                <button
                  type="button"
                  onClick={() => {
                    setReplayExportOpen(false);
                    setReplayExportCode("");
                  }}
                >
                  Close
                </button>
              </div>
              <p style={{ marginTop: 10 }}>
                Export this replay bundle to reproduce or replay the match from the starting state.
              </p>
              <textarea
                readOnly
                value={replayExportCode}
                rows={8}
                style={{ width: "100%", padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
              />
              <div style={{ marginTop: 12, display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" onClick={handleCopyReplayExport}>
                  Copy
                </button>
              </div>
            </div>
          </div>
        )}

        {replayImportOpen && (
          <div className="overlay-backdrop" role="dialog" aria-modal="true">
            <div className="overlay-panel" style={{ width: "min(720px, 95vw)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <h2 style={{ margin: 0 }}>Import Replay</h2>
                <button
                  type="button"
                  onClick={() => {
                    setReplayImportOpen(false);
                    setReplayImportCode("");
                    setReplayImportError(null);
                    setReplayImportBundle(null);
                  }}
                >
                  Close
                </button>
              </div>
              <p style={{ marginTop: 10 }}>
                Paste a replay bundle JSON to load it for replay.
              </p>
              <textarea
                value={replayImportCode}
                onChange={(event) => {
                  setReplayImportCode(event.target.value);
                  setReplayImportError(null);
                }}
                rows={8}
                style={{ width: "100%", padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
              />
              {replayImportError && (
                <div style={{ marginTop: 8, color: "#b3261e", fontSize: 13 }}>
                  {replayImportError}
                </div>
              )}
              {replayImportBundle && !replayImportError && (
                <div style={{ marginTop: 8, color: "#1b5e20", fontSize: 13 }}>
                  Replay bundle loaded: {replayImportBundle.entries.length} actions.
                </div>
              )}
              <div style={{ marginTop: 12, display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" onClick={handleReplayImportValidate}>
                  Validate
                </button>
                <button type="button" onClick={handleReplayImportLoad}>
                  Load
                </button>
              </div>
            </div>
          </div>
        )}

        {settingsOpen && (
          <div className="overlay-backdrop" role="dialog" aria-modal="true">
            <div className="overlay-panel" style={{ width: "min(420px, 94vw)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <h2 style={{ margin: 0 }}>Settings</h2>
                <button type="button" onClick={() => setSettingsOpen(false)}>Close</button>
              </div>
              <div style={{ marginTop: 12, display: "grid", gap: 12 }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>Audio</h3>
                <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <span>Master Mute</span>
                  <input
                    type="checkbox"
                    checked={settings.masterMuted}
                    onChange={(event) => updateSettings({ ...settings, masterMuted: event.target.checked })}
                  />
                </label>
                <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <span>SFX Enabled</span>
                  <input
                    type="checkbox"
                    checked={settings.sfxEnabled}
                    onChange={(event) => updateSettings({ ...settings, sfxEnabled: event.target.checked })}
                  />
                </label>
                <label style={{ display: "grid", gap: 6 }}>
                  <span>SFX Volume: {Math.round(settings.sfxVolume * 100)}%</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    disabled={settings.masterMuted || !settings.sfxEnabled}
                    value={Math.round(settings.sfxVolume * 100)}
                    onChange={(event) => updateSettings({ ...settings, sfxVolume: Number(event.target.value) / 100 })}
                  />
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const unlocked = audioDebugSnapshot.locked
                      ? await attemptAudioUnlock("settings:test-sound")
                      : true;
                    if (!unlocked) return;
                    playSfx("click", { volumeMul: 0.8 });
                  }}
                >
                  Test Sound
                </button>
                <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <span>Ambient Enabled</span>
                  <input
                    type="checkbox"
                    checked={settings.ambientEnabled}
                    onChange={(event) => {
                      if (event.target.checked && audioDebugSnapshot.locked) {
                        setAudioHint("Audio locked — click anywhere to enable sound.");
                      }
                      updateSettings({ ...settings, ambientEnabled: event.target.checked });
                    }}
                  />
                </label>
                <label style={{ display: "grid", gap: 6 }}>
                  <span>Ambient Volume: {Math.round(settings.ambientVolume * 100)}%</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    disabled={settings.masterMuted || !settings.ambientEnabled}
                    value={Math.round(settings.ambientVolume * 100)}
                    onChange={(event) => updateSettings({ ...settings, ambientVolume: Number(event.target.value) / 100 })}
                  />
                </label>
                {AUDIO_DEV && showDebugInfo && (
                  <div style={{ border: "1px solid rgba(255,255,255,0.2)", borderRadius: 8, padding: 10, display: "grid", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>Audio Debug</strong>
                    <div style={{ fontSize: 12, opacity: 0.9 }}>
                      Audio locked: <b>{String(audioDebugSnapshot.locked)}</b>
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.9 }}>
                      locked={String(audioDebugSnapshot.locked)} unlocked={String(audioDebugSnapshot.unlocked)} inFlight={String(audioDebugSnapshot.unlockInFlight)} pendingAmbient={String(audioDebugSnapshot.pendingAmbientStart)}
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.9 }}>
                      masterMuted={String(audioDebugSnapshot.masterMuted)} sfxEnabled={String(audioDebugSnapshot.sfxEnabled)} ambientEnabled={String(audioDebugSnapshot.ambientEnabled)}
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.9 }}>
                      context={audioDebugSnapshot.audioContextState} sfxVolume={audioDebugSnapshot.sfxVolume.toFixed(2)} ambientVolume={audioDebugSnapshot.ambientVolume.toFixed(2)}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button type="button" onClick={() => { void attemptAudioUnlock("debug:unlock-button"); }}>
                        Unlock Audio
                      </button>
                      <button type="button" onClick={async () => {
                        const unlocked = audioDebugSnapshot.locked
                          ? await attemptAudioUnlock("debug:test-click-sound")
                          : true;
                        if (!unlocked) return;
                        playSfx("click", { volumeMul: 0.8 });
                      }}>Test Click Sound</button>
                      <button type="button" onClick={() => playSfx("orbPlace", { volumeMul: 0.8 })}>Play Orb Place Test</button>
                      <button type="button" onClick={() => startAmbient()}>Play Ambient Test</button>
                      <button type="button" onClick={() => stopAmbient()}>Stop Ambient</button>
                    </div>
                  </div>
                )}
                {audioHint && <div style={{ fontSize: 12, color: "#c08f2a" }}>{audioHint}</div>}
                <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <span>Reduce Motion</span>
                  <input
                    type="checkbox"
                    checked={settings.reduceMotion}
                    onChange={(event) => updateSettings({ ...settings, reduceMotion: event.target.checked })}
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {shortcutsOpen && (
          <div className="overlay-backdrop" role="dialog" aria-modal="true">
            <div className="overlay-panel" style={{ width: "min(520px, 92vw)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <h2 style={{ margin: 0 }}>Keyboard Shortcuts</h2>
                <button type="button" onClick={() => setShortcutsOpen(false)}>
                  Close
                </button>
              </div>
              <div style={{ marginTop: 12, display: "grid", gap: 8, fontSize: 14 }}>
                <div><b>D</b> — Draw 2</div>
                <div><b>E</b> — End Play</div>
                <div><b>A</b> — Advance Turn</div>
                <div><b>U</b> — Undo</div>
                <div><b>L</b> — Toggle Log</div>
                <div><b>?</b> or <b>Shift + /</b> — Open Tutorial</div>
                <div><b>Esc</b> — Clear Selection</div>
              </div>
            </div>
          </div>
        )}

        <StatsModal
          open={statsOpen}
          activeProfileId={activeProfileId}
          profiles={profiles}
          matches={matches}
          onClose={() => setStatsOpen(false)}
          onReset={() => setMatches(loadMatches())}
          onCreateProfile={() => {
            setStatsOpen(false);
            setRegisterModalOpen(true);
            setScreen("SPLASH");
          }}
        />

        {showHowTo && <HowToOverlay onClose={() => setShowHowTo(false)} />}
        <TutorialOverlay
          open={tutorialOpen}
          mode={tutorialMode}
          steps={TUTORIAL_STEPS}
          currentIndex={tutorialIndex}
          onPrev={() => setTutorialIndex((prev) => Math.max(0, prev - 1))}
          onNext={() => setTutorialIndex((prev) => Math.min(prev + 1, TUTORIAL_STEPS.length - 1))}
          onClose={() => setTutorialOpen(false)}
          onSkip={() => {
            markSeenTutorial();
            setTutorialOpen(false);
          }}
          onDone={() => {
            markSeenTutorial();
            setTutorialOpen(false);
          }}
        />

        <div className="game-layout">
          <div className="game-main">
            <div className="game-content">
          {isDev && showDeterminismTools && (
            <DeterminismPanel
              bundle={replayImportBundle ?? buildReplayBundle()}
              presentState={state}
              reducer={reducer}
              onReplaceState={handleDeterminismReplaceState}
            />
          )}

          {isDev && showInspector && (
            <div className="game-inspector ui-panel">
              <div className="game-inspector__header">
                <h3 className="game-inspector__title">Game Inspector</h3>
                <div className="game-inspector__meta">Dev-only</div>
              </div>
              <div className="game-inspector__stats">
                <div><b>Seed:</b> {state.seed}</div>
                <div><b>Phase:</b> {state.phase}</div>
                <div><b>Turn:</b> {state.turn}</div>
                <div><b>Active:</b> Player {state.active + 1}</div>
                <div><b>Plays Remaining:</b> {state.counters.playsRemaining}</div>
                <div><b>Impacts Remaining:</b> {state.counters.impactsRemaining}</div>
                <div>
                  <b>Network Status:</b>{" "}
                  {isSupabaseConfigured
                    ? (backendStatus === "connected" ? "Available" : "Unavailable")
                    : "Unavailable"}
                </div>
              </div>
              <div className="game-inspector__section">
                <div className="game-inspector__sectionTitle">Last Action</div>
                <pre className="game-inspector__pre">
                  {lastAction ? JSON.stringify(lastAction, null, 2) : "None"}
                </pre>
              </div>
              <div className="game-inspector__section">
                <div className="game-inspector__sectionTitle">State JSON</div>
                <pre className="game-inspector__json">
                  {JSON.stringify(state, null, 2)}
                </pre>
              </div>
            </div>
          )}

              <div data-testid="core-status" className="layout-region layout-region--status">
                <CoreStatusStrip
                state={displayedState}
                active={displayActive}
                canWaterSwap={canWaterSwap}
                canGasRedraw={canGasRedraw}
                waterSwapPick={waterSwapPick}
                pulsePlayer={corePulse?.player}
                pulseKey={corePulse?.key}
                usedKeys={usedKeys}
              />
              </div>
              <CoachStrip
                hints={coachEnabled ? coachHints : []}
                onAction={onCoachAction}
                isActionDisabled={(hint) => hint.actionLabel === "Draw" && !canDraw}
              />

              <div className="action-banner" role="status" aria-live="polite">{actionBannerText}</div>

              <div className="game-arena-row layout-region layout-region--board" data-testid="region-main-board">
            {showPlayerZeroPanel && <PlayerPanel
              title="Player 1"
              player={0}
              panelTestId="player-panel-0"
              headerTestId="player-header-0"
              actionsRowTestId="actions-row-0"
              undoButtonTestId="btn-undo"
              statsRightTestId="panel-stats-right-0"
              core={displayedState.players[0].planet.core}
              planetSlots={displayedState.players[0].planet.slots}
              planetViz={displayedP0Viz}
              locked={displayedState.players[0].planet.locked}
              terraformMin={3}
              progress={displayedP0Progress}
              pulseTypes={progressPulse[0]?.types}
              onClickSlot={!isPreviewMode && active === 0 ? onClickSlot : undefined}
              selected={!isPreviewMode && active === 0 ? selected : { kind: "NONE" }}
              waterSwapPick={!isPreviewMode && active === 0 ? waterSwapPick : null}
              waterSwapMode={!isPreviewMode && active === 0 && canWaterSwap && selected.kind === "NONE"}
              legalSlots={legalSlotsByPlayer[0]}
              showSlotAffordances={showSlotAffordances && !isPreviewMode && active === 0}
              flashSlots={active === 0 ? activeFlashSlots : otherFlashSlots}
              flashFx={active === 0 ? activeFlashFx : otherFlashFx}
              placeBurst={placeBurst && placeBurst.player === 0 ? placeBurst : null}
              isActive={displayActive === 0}
              isCpu={playVsComputer && 0 === aiConfig.player}
              cpuPersonality={playVsComputer && 0 === aiConfig.player ? aiConfig.personality : undefined}
              fracture={fracturePlayer === 0}
              reduceMotion={settings.reduceMotion}
              showTurnControls={mode === "LOCAL_2P"}
              turnControls={{
                canDraw: !isPreviewMode && canDraw && active === 0,
                canEndPlay: !isPreviewMode && canEndPlay && active === 0,
                canAdvance: !isPreviewMode && canAdvance && active === 0,
                canUndo: !isPreviewMode && canUndo && active === 0,
                emphasizeEndPlay: !isPreviewMode && endPlayReady && active === 0,
                emphasizeAdvance: !isPreviewMode && advanceReady && active === 0,
                drawDisabledReason,
                endPlayDisabledReason,
                advanceDisabledReason,
                onDraw2: handleDraw2,
                onEndPlay: handleEndPlay,
                onAdvance: handleAdvance,
                onUndo: handleUndo,
              }}
              controlsId={!isPreviewMode && active === 0 ? "ui-player-controls" : undefined}
              drawId={!isPreviewMode && active === 0 ? "ui-btn-draw" : undefined}
              endPlayId={!isPreviewMode && active === 0 ? "ui-btn-endplay" : undefined}
              advanceId={!isPreviewMode && active === 0 ? "ui-btn-advance" : undefined}
              drawRef={!isPreviewMode && active === 0 ? drawRef : undefined}
              endPlayRef={!isPreviewMode && active === 0 ? endPlayRef : undefined}
              advanceRef={!isPreviewMode && active === 0 ? advanceRef : undefined}
              undoRef={!isPreviewMode && active === 0 ? undoRef : undefined}
            />}
            <div id="ui-arena" style={{ display: "contents" }}>
              <div data-testid="arena" className="game-arena-center">
                <ArenaView
                  lastEvent={arenaEvent}
                  bagCount={displayedState.bag.length}
                  discardCount={displayedState.discard.length}
                  activePlayer={displayActive}
                  p0Viz={displayedP0Viz}
                  p1Viz={displayedP1Viz}
                />
              </div>
            {showPlayerOnePanel && <PlayerPanel
              title={`Player 2${playVsComputer ? " (CPU)" : ""}`}
              player={1}
              panelTestId="player-panel-1"
              headerTestId="player-header-1"
              actionsRowTestId="actions-row-1"
              undoButtonTestId="btn-undo-1"
              statsRightTestId="panel-stats-right-1"
              core={displayedState.players[1].planet.core}
              planetSlots={displayedState.players[1].planet.slots}
              planetViz={displayedP1Viz}
              locked={displayedState.players[1].planet.locked}
              terraformMin={3}
              progress={displayedP1Progress}
              pulseTypes={progressPulse[1]?.types}
              onClickSlot={!isPreviewMode && active === 1 ? onClickSlot : undefined}
              selected={!isPreviewMode && active === 1 ? selected : { kind: "NONE" }}
              waterSwapPick={!isPreviewMode && active === 1 ? waterSwapPick : null}
              waterSwapMode={!isPreviewMode && active === 1 && canWaterSwap && selected.kind === "NONE"}
              legalSlots={legalSlotsByPlayer[1]}
              showSlotAffordances={showSlotAffordances && !isPreviewMode && active === 1}
              flashSlots={active === 1 ? activeFlashSlots : otherFlashSlots}
              flashFx={active === 1 ? activeFlashFx : otherFlashFx}
              placeBurst={placeBurst && placeBurst.player === 1 ? placeBurst : null}
              isActive={displayActive === 1}
              isCpu={playVsComputer && 1 === aiConfig.player}
              cpuPersonality={playVsComputer && 1 === aiConfig.player ? aiConfig.personality : undefined}
              fracture={fracturePlayer === 1}
              reduceMotion={settings.reduceMotion}
              showTurnControls={mode === "LOCAL_2P"}
              turnControls={{
                canDraw: !isPreviewMode && canDraw && active === 1,
                canEndPlay: !isPreviewMode && canEndPlay && active === 1,
                canAdvance: !isPreviewMode && canAdvance && active === 1,
                canUndo: !isPreviewMode && canUndo && active === 1,
                emphasizeEndPlay: !isPreviewMode && endPlayReady && active === 1,
                emphasizeAdvance: !isPreviewMode && advanceReady && active === 1,
                drawDisabledReason,
                endPlayDisabledReason,
                advanceDisabledReason,
                onDraw2: handleDraw2,
                onEndPlay: handleEndPlay,
                onAdvance: handleAdvance,
                onUndo: handleUndo,
              }}
              controlsId={!isPreviewMode && active === 1 ? "ui-player-controls" : undefined}
              drawId={!isPreviewMode && active === 1 ? "ui-btn-draw" : undefined}
              endPlayId={!isPreviewMode && active === 1 ? "ui-btn-endplay" : undefined}
              advanceId={!isPreviewMode && active === 1 ? "ui-btn-advance" : undefined}
              drawRef={!isPreviewMode && active === 1 ? drawRef : undefined}
              endPlayRef={!isPreviewMode && active === 1 ? endPlayRef : undefined}
              advanceRef={!isPreviewMode && active === 1 ? advanceRef : undefined}
              undoRef={!isPreviewMode && active === 1 ? undoRef : undefined}
            />}
          </div>

            <div className="game-bottom-row layout-region layout-region--supporting" data-testid="region-supporting">
            <div data-testid="hand-panel" className={`hand-panel hand-panel--active${isLastPlay ? " hand-last-play" : ""}`} id="ui-hand-panel">
              <div className="hand-panel__header">
                <h3 className="hand-panel__title">Hand (Player {active + 1})</h3>
                {playVsComputer && active === 1 && !aiPaused && <div style={{ fontSize: 12, color: "#9cc1ff" }}>Computer thinking…</div>}
                <div className="hand-panel__hint">
                  Tap Terraform/Colonize then a slot. Select an Impact to choose its target.
                  {canGasRedraw && <span> (Tip: <b>Shift-click</b> to Gas Redraw)</span>}
                </div>
              </div>

              {showDiscard && (
                <div style={{ marginTop: 6, padding: 6, borderRadius: 8, background: "rgba(150, 80, 80, 0.2)" }}>
                  <b>Hand overflow.</b> Discard until you have 3 or fewer.
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                    {activeHand.map((o, i) => (
                      <button key={i} onClick={() => onDiscardIndex(i)}>
                        Discard #{i + 1}: {orbLabel(o)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="hand-scroll">
                {displayHand.length === 0 && <div className="hand-empty">No orbs in hand. Press DRAW to pull from the Temporal Anomaly.</div>}
                {displayHand.map((o, i) => {
                  const isSel = selected.kind === "HAND" && selected.handIndex === i;
                  const isImpact = o.kind === "IMPACT";
                  const disabledReason = getOrbDisabledReason(
                    state,
                    o,
                    active,
                    state.phase,
                    playsRemaining,
                    impactsRemaining,
                    (p: 0 | 1) => abilitiesEnabled(state, p),
                    state.handCap ?? 3,
                  );
                  const isDisabled = isPreviewMode || disabledReason !== null;
                  const handTokenClass = `hand-token${isDisabled ? " orb-disabled" : ""}`;

                  const orbToken = (
                    <OrbToken
                      orb={o}
                      size="md"
                      selected={isSel}
                      disabled={isDisabled}
                      hovered={!isDisabled && hoveredHandIndex === i}
                      disabledReason={disabledReason ?? undefined}
                      actionable={isImpact && canPlayImpact && !isDisabled}
                      title={disabledReason ?? orbTooltip(o)}
                      onClick={isDisabled ? undefined : (e) => onClickHand(i, e)}
                    />
                  );

                  return (
                    <div
                      key={i}
                      className={handTokenClass}
                      onMouseEnter={() => {
                        if (!isDisabled) {
                          setHoveredHandIndex(i);
                          if (isImpact) setHoveredImpactIndex(i);
                          if (hoverSfxLimiterRef.current()) playSfx("click", { volumeMul: 0.35 });
                        }
                      }}
                      onMouseLeave={() => {
                        setHoveredHandIndex((prev) => (prev === i ? null : prev));
                        if (isImpact && !isDisabled) setHoveredImpactIndex((prev) => (prev === i ? null : prev));
                      }}
                    >
                      {disabledReason ? (
                        <Tooltip content={disabledReason}>{orbToken}</Tooltip>
                      ) : (
                        orbToken
                      )}
                      <div className="orb-label">{orbShort(o)}</div>
                      {isImpact && !isDisabled && <div className="hand-impact-hint">Select target</div>}
                    </div>
                  );
                })}
              </div>

              {selected.kind === "HAND" && selected.orb.kind !== "IMPACT" && (
                <div className="hand-selection-note">
                  Selected: <b>{orbLabel(selected.orb)}</b> · {legalSlotsByPlayer[active].size > 0 ? "Choose a highlighted slot." : "No legal placement."}
                  <button className="ui-btn ui-btn--ghost" onClick={clearSelection}>Clear</button>
                </div>
              )}
              {selected.kind === "HAND" && selected.orb.kind === "IMPACT" && (
                <div className="impact-target-box ui-panel">
                  <div className="impact-target-title">Impact Targeting</div>
                  {selectedImpactOutcome && <div className="impact-target-outcome" aria-live="polite">{selectedImpactOutcome}</div>}
                  <div className="impact-target-row">
                    <label className="impact-target-option">
                      <input
                        type="radio"
                        name="impact-target"
                        value="OPPONENT"
                        checked={impactTarget === "OPPONENT"}
                        onChange={() => setImpactTarget("OPPONENT")}
                      />
                      Opponent
                    </label>
                    <label className="impact-target-option">
                      <input
                        type="radio"
                        name="impact-target"
                        value="SELF"
                        checked={impactTarget === "SELF"}
                        onChange={() => setImpactTarget("SELF")}
                      />
                      Self
                    </label>
                    <button className="ui-btn ui-btn--primary" onClick={onPlaySelectedImpact} disabled={isPreviewMode || !canPlayImpact}>
                      Fire Impact
                    </button>
                    <button className="ui-btn ui-btn--ghost" onClick={clearSelection}>Clear</button>
                  </div>
                </div>
              )}
            </div>

              </div>
            </div>
          </div>
          </div>
          {isMobileLayout ? (
            <div className="mobile-secondary-panel layout-region layout-region--secondary" data-testid="mobile-secondary-panel">
              {mobileSecondarySection === "players" && (
                <div className="mobile-secondary-card ui-panel" data-testid="mobile-players-panel">
                  <h3>Players</h3>
                  <div className="mobile-player-summary-grid">
                    <div className={`mobile-player-summary${displayActive === 0 ? " mobile-player-summary--active" : ""}`}>
                      <div className="mobile-player-summary__title">Player 1</div>
                      <div>Life: {displayedP0Viz.life}</div>
                      <div>{displayActive === 0 ? "Active" : "Waiting"}</div>
                    </div>
                    <div className={`mobile-player-summary${displayActive === 1 ? " mobile-player-summary--active" : ""}`}>
                      <div className="mobile-player-summary__title">Player 2</div>
                      <div>Life: {displayedP1Viz.life}</div>
                      <div>{displayActive === 1 ? "Active" : "Waiting"}</div>
                    </div>
                  </div>
                </div>
              )}
              {mobileSecondarySection === "history" && (
                <div id="turn-history-panel" data-testid="turn-history-panel">
                  <TurnHistoryPanel
                    entries={actionLog}
                    onClose={() => setMobileSecondarySection("players")}
                    onJumpToIndex={handleJumpToHistoryIndex}
                    onJumpToStart={handleJumpToHistoryStart}
                    onJumpToLatest={handleJumpToHistoryLatest}
                    previewIndex={previewIndex}
                    isPreviewMode={isPreviewMode}
                    onExitPreview={handleExitPreviewMode}
                    orbDetailsPreview={hoveredImpactPreview}
                  />
                </div>
              )}
              {mobileSecondarySection === "piles" && (
                <div className="mobile-secondary-card ui-panel" data-testid="mobile-piles-panel">
                  <h3>Piles</h3>
                  <div className="mobile-piles-grid">
                    <div className="mobile-pile-item"><span>Anomaly</span><b>{displayedState.bag.length}</b></div>
                    <div className="mobile-pile-item"><span>Discard</span><b>{displayedState.discard.length}</b></div>
                  </div>
                </div>
              )}
              {mobileSecondarySection === "inspect" && (
                <div className="mobile-secondary-card ui-panel" data-testid="mobile-inspect-panel">
                  <h3>Inspect</h3>
                  <div className="mobile-inspect-status" data-testid="mobile-inspect-status">
                    {hoveredImpactPreview ? `Selected: ${hoveredImpactPreview.impact}` : "Tap an impact orb to preview."}
                  </div>
                  {hoveredImpactPreview ? (
                    <ImpactPreviewPanel preview={hoveredImpactPreview} compact />
                  ) : (
                    <p className="historyOrbDetails__empty">Select an impact from hand to view details here.</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            isHistoryOpen && (
              <div id="turn-history-panel" data-testid="turn-history-panel">
                <TurnHistoryPanel
                  entries={actionLog}
                  onClose={() => setIsHistoryOpen(false)}
                  onJumpToIndex={handleJumpToHistoryIndex}
                  onJumpToStart={handleJumpToHistoryStart}
                  onJumpToLatest={handleJumpToHistoryLatest}
                  previewIndex={previewIndex}
                  isPreviewMode={isPreviewMode}
                  onExitPreview={handleExitPreviewMode}
                  orbDetailsPreview={hoveredImpactPreview}
                />
              </div>
            )
          )}
        </div>

        <PlaytestFeedbackModal
          open={playtestFeedbackOpen && state.phase === "GAME_OVER"}
          value={feedbackAnswers}
          onChange={setFeedbackAnswers}
          onClose={() => setPlaytestFeedbackOpen(false)}
          onCopy={() => {
            void handleCopyReportBundle(feedbackAnswers);
          }}
        />
      </div>
    </GameErrorBoundary>
  );
}


function CoreStatusStrip({
  state,
  active,
  canWaterSwap,
  canGasRedraw,
  waterSwapPick,
  pulsePlayer,
  pulseKey,
  usedKeys,
}: {
  state: GameState;
  active: 0 | 1;
  canWaterSwap: boolean;
  canGasRedraw: boolean;
  waterSwapPick: number | null;
  pulsePlayer?: 0 | 1;
  pulseKey?: string;
  usedKeys: { 0: string[]; 1: string[] };
}) {
  const p0 = state.players[0];
  const p1 = state.players[1];
  const showFirstTurnHint = state.turn === 1 && state.phase !== "GAME_OVER";
  const activeCore = state.players[active].planet.core;

  return (
    <div className="coach-strip" id="ui-core-status">
      <div className="coach-grid">
        <CoreStatusCard who="Player 1" state={state} p={0} pulseKey={pulseKey} pulsePlayer={pulsePlayer} usedKeys={usedKeys} />
        <CoreStatusCard who="Player 2" state={state} p={1} pulseKey={pulseKey} pulsePlayer={pulsePlayer} usedKeys={usedKeys} />
      </div>
      <div style={{ marginTop: 6, display: "grid", gap: 4 }}>
        {showFirstTurnHint && (
          <div>
            <b>Recommended first turn:</b> {getFirstTurnHint(activeCore)}
          </div>
        )}
        {(canWaterSwap || canGasRedraw) && (
          <div>
            <b>Core actions:</b>{" "}
            {canWaterSwap && (
              <span>
                Water Swap ready — click two Terraform slots
                {waterSwapPick !== null ? ` (first: ${waterSwapPick})` : ""}.
              </span>
            )}
            {canGasRedraw && <span> Gas Redraw ready — Shift-click a hand orb.</span>}
          </div>
        )}
        <div>
          <b>Player 1</b> Terraform {terraformCount(p0.planet.slots)}/{p0.planet.slots.length} • Colonize types {colonizeTypesCount(p0.planet.slots)}/4
          &nbsp;&nbsp;|&nbsp;&nbsp;
          <b>Player 2</b> Terraform {terraformCount(p1.planet.slots)}/{p1.planet.slots.length} • Colonize types {colonizeTypesCount(p1.planet.slots)}/4
        </div>
      </div>
    </div>
  );
}

function getCoreSpecialDescription(state: GameState, p: 0 | 1): { text: string; key?: string; used?: boolean } {
  const ps = state.players[p];
  switch (ps.planet.core) {
    case "LAND":
      return {
        text: "Free Terraform when opening a turn",
        key: "LAND_FREE_TERRAFORM_USED",
        used: Boolean(ps.abilities.land_free_terraform_used_turn),
      };
    case "WATER":
      return {
        text: "Swap a Terraform orb",
        key: "WATER_SWAP_USED",
        used: Boolean(ps.abilities.water_swap_used_turn),
      };
    case "ICE":
      return {
        text: "Shield one slot from impact",
        key: "ICE_SHIELD_USED",
        used: Boolean(ps.abilities.ice_shield_used_turn),
      };
    case "GAS":
      return {
        text: "Redraw once per turn",
        key: "GAS_REDRAW_USED",
        used: Boolean(ps.abilities.gas_redraw_used_turn),
      };
    case "LAVA":
      return { text: "Adds +1 severity to your impacts" };
    default:
      return { text: "Core passive effect active" };
  }
}

function CoreStatusCard({
  who,
  state,
  p,
  pulseKey,
  pulsePlayer,
}: {
  who: string;
  state: GameState;
  p: 0 | 1;
  pulseKey?: string;
  pulsePlayer?: 0 | 1;
  usedKeys: { 0: string[]; 1: string[] };
}) {
  const ps = state.players[p];
  const enabled = abilitiesEnabled(state, p);
  const special = getCoreSpecialDescription(state, p);
  const statusSuffix = special.used ? "(Used)" : "(Available)";

  return (
    <div className="coach-card">
      <div style={{ fontWeight: 800 }}>{who}</div>
      <div className="coach-row">
        <div style={{ color: "rgba(237,239,246,0.7)" }}>Core</div>
        <div className="core-status__value" style={{ fontWeight: 700 }} title={corePassiveTooltip(ps.planet.core)}>
          {ps.planet.core}
        </div>
      </div>
      <div className="coach-row">
        <div style={{ color: "rgba(237,239,246,0.7)" }}>Abilities</div>
        <div className="core-status__value" style={{ fontWeight: 700 }}>
          {enabled ? "Enabled" : `Disabled (until turn ${ps.abilities.disabled_until_turn})`}
        </div>
      </div>
      <div className="coach-row">
        <div style={{ color: "rgba(237,239,246,0.7)" }}>Core Special</div>
        <div
          className={`core-status__value core-status__special${special.used ? " core-status__value--used" : ""}${pulsePlayer === p && special.key === pulseKey ? " core-status__value--pulse" : ""}`}
          style={{ fontWeight: 700 }}
          title={getCoreInfo(ps.planet.core).passive}
        >
          {special.text} {statusSuffix}
        </div>
      </div>
    </div>
  );
}


function PlayerPanel(props: {
  id?: string;
  panelTestId?: string;
  headerTestId?: string;
  actionsRowTestId?: string;
  undoButtonTestId?: string;
  statsRightTestId?: string;
  title: string;
  player: 0 | 1;
  core: Core;
  planetSlots: (Orb | null)[];
  planetViz: PlanetViz;
  locked: boolean[];
  terraformMin: number;
  progress: ProgressState;
  pulseTypes?: ColonizeType[];
  onClickSlot?: (i: number) => void;
  selected: Selected;
  waterSwapMode: boolean;
  waterSwapPick: number | null;
  legalSlots: Set<number>;
  showSlotAffordances: boolean;
  flashSlots: number[];
  flashFx?: Impact | null;
  placeBurst?: PlaceBurst;
  isActive?: boolean;
  showTurnControls?: boolean;
  turnControls?: {
    canDraw: boolean;
    canEndPlay: boolean;
    canAdvance: boolean;
    canUndo: boolean;
    emphasizeEndPlay?: boolean;
    emphasizeAdvance?: boolean;
    drawDisabledReason?: string | null;
    endPlayDisabledReason?: string | null;
    advanceDisabledReason?: string | null;
    onDraw2: () => void;
    onEndPlay: () => void;
    onAdvance: () => void;
    onUndo: () => void;
  };
  controlsId?: string;
  drawId?: string;
  endPlayId?: string;
  advanceId?: string;
  drawRef?: React.Ref<HTMLButtonElement>;
  endPlayRef?: React.Ref<HTMLButtonElement>;
  advanceRef?: React.Ref<HTMLButtonElement>;
  undoRef?: React.Ref<HTMLButtonElement>;
  isCpu?: boolean;
  cpuPersonality?: AiPersonality;
  fracture?: boolean;
  reduceMotion?: boolean;
}) {
  const tCount = terraformCount(props.planetSlots);
  const cTypes = colonizeTypesCount(props.planetSlots);
  const ok = tCount >= props.terraformMin;

  return (
    <div
      className={[
        "player-panel",
        props.isActive ? "player-panel--active" : "player-panel--inactive",
        props.fracture ? "player-panel--fracture" : "",
        props.fracture && !props.reduceMotion ? "player-panel--fracture-shake" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-testid={props.panelTestId}
    >
      <div className="player-panel__header" data-testid={props.headerTestId}>
        <PlayerHeader
          title={props.title}
          player={props.player}
          core={props.core}
          progress={props.progress}
          pulseTypes={props.pulseTypes}
          planetViz={props.planetViz}
          isCpu={props.isCpu}
          cpuPersonality={props.cpuPersonality}
        />
      </div>

      {props.showTurnControls && props.turnControls && (
        <div className="actionsRow" id={props.controlsId} data-testid={props.actionsRowTestId}>
          <div className="actionsLeft player-panel__controls">
            <Tooltip
              content={props.turnControls.drawDisabledReason ?? ""}
              disabled={!props.turnControls.drawDisabledReason}
            >
              <button
                className="ui-btn ui-btn--primary"
                id={props.drawId}
                ref={props.drawRef}
                disabled={!props.turnControls.canDraw}
                aria-disabled={!props.turnControls.canDraw || undefined}
                title={props.turnControls.drawDisabledReason ?? undefined}
                onClick={props.turnControls.onDraw2}
              >
                Draw
              </button>
            </Tooltip>
            <Tooltip
              content={props.turnControls.endPlayDisabledReason ?? ""}
              disabled={!props.turnControls.endPlayDisabledReason}
            >
              <button
                className={`ui-btn ui-btn--primary${props.turnControls.emphasizeEndPlay ? " btn-nudge" : ""}`}
                id={props.endPlayId}
                ref={props.endPlayRef}
                disabled={!props.turnControls.canEndPlay}
                aria-disabled={!props.turnControls.canEndPlay || undefined}
                title={props.turnControls.endPlayDisabledReason ?? undefined}
                onClick={props.turnControls.onEndPlay}
              >
                End Play
              </button>
            </Tooltip>
            {props.turnControls.emphasizeEndPlay && (
              <div className="turn-nudge-text">Ready to End Play</div>
            )}
            <Tooltip
              content={props.turnControls.advanceDisabledReason ?? ""}
              disabled={!props.turnControls.advanceDisabledReason}
            >
              <button
                id={props.advanceId}
                ref={props.advanceRef}
                disabled={!props.turnControls.canAdvance}
                aria-disabled={!props.turnControls.canAdvance || undefined}
                className={`ui-btn ui-btn--primary${props.turnControls.emphasizeAdvance ? " btn-nudge btn-nudge-advance" : ""}`}
                title={props.turnControls.advanceDisabledReason ?? undefined}
                onClick={props.turnControls.onAdvance}
              >
                Advance
              </button>
            </Tooltip>
            {props.turnControls.emphasizeAdvance && (
              <div className="turn-nudge-text turn-nudge-text--advance">Ready to Advance</div>
            )}
            <button
              className="ui-btn ui-btn--ghost"
              ref={props.undoRef}
              data-testid={props.undoButtonTestId}
              disabled={!props.turnControls.canUndo}
              onClick={props.turnControls.onUndo}
            >
              Undo
            </button>
          </div>
          <div className="actionsRight" aria-label={`Player ${props.player + 1} planet totals`} data-testid={props.statsRightTestId}>
            <span className="statChip">Terraform {tCount}/{props.planetSlots.length} {ok ? "OK" : "LOW"}</span>
            <span className="statSep" aria-hidden>•</span>
            <span className="statChip">Colonize {cTypes}/4</span>
          </div>
        </div>
      )}

      <div className={`player-panel__slots${props.planetSlots.length > 6 ? " player-panel__slots--wide" : ""}`}>
        {props.planetSlots.map((s, i) => {
          const locked = props.locked[i];
          const clickable = !!props.onClickSlot;
          const waterPick = props.waterSwapMode && props.waterSwapPick === i;
          const flashSlot = props.flashSlots.includes(i);
          const fxStyle = flashSlot && props.flashFx ? fxForImpact(props.flashFx) : null;
          const slotFxClass = fxStyle ? fxStyle.slotClass : "fx-slot-generic";
          const isLegalSlot = props.legalSlots.has(i);
          const showLegality = props.showSlotAffordances && !locked;
          const slotBurst = props.placeBurst?.slotIndex === i;
          const slotClass = [
            "player-panel__slot-btn",
            s ? "player-panel__slot-btn--occupied" : "",
            flashSlot ? "slot-flash" : "",
            slotBurst ? "player-panel__slot-btn--placed" : "",
            showLegality ? (isLegalSlot ? "player-panel__slot-btn--valid" : "player-panel__slot-btn--invalid") : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <button
              key={i}
              className={slotClass}
              onClick={() => props.onClickSlot?.(i)}
              disabled={!clickable}
              style={{
                border: waterPick ? "2px solid rgba(140,170,255,0.6)" : "1px solid rgba(255,255,255,0.18)",
                textAlign: "center",
                cursor: clickable ? "pointer" : "default",
                opacity: clickable ? undefined : 0.92,
                background: "rgba(10,14,24,0.5)",
                color: "#EDEFF6",
              }}
              title={
                s
                  ? orbTooltip(s)
                  : locked
                    ? "Locked slot"
                    : props.waterSwapMode
                      ? "Water Swap: click terraform slots"
                      : "Planet slot"
              }
            >
              {flashSlot && (
                <span
                  className={`fx-slot-overlay ${slotFxClass}`}
                  style={fxStyle ? ({ ["--fx-accent" as string]: fxStyle.accent } as React.CSSProperties) : undefined}
                  aria-hidden
                />
              )}
              <div className="player-panel__slot-content">
                <div className="slot-circle">
                  {s ? (
                    <OrbToken
                      orb={s}
                      size={props.planetSlots.length > 6 ? "md" : "slot"}
                      selected={waterPick}
                      disabled={locked}
                      title={orbTooltip(s)}
                      burst={slotBurst}
                      animateIn={slotBurst}
                    />
                  ) : (
                    <span className="slot-empty" />
                  )}
                </div>
                <div className="player-panel__slot-label">
                  Slot {i + 1}{locked ? " • Locked" : ""}
                </div>
                {showLegality && isLegalSlot && <div className="slot-hint">Place here</div>}
                {props.waterSwapMode && s?.kind === "TERRAFORM" && !locked && (
                  <div className="slot-hint">Swap</div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {props.isActive && (
        <div className="player-panel__active-indicator" data-testid="active-indicator">
          ACTIVE PLAYER
        </div>
      )}
    </div>
  );
}

function HowToOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div className="overlay-backdrop" role="dialog" aria-modal="true">
      <div className="overlay-panel">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>How to Play</h2>
          <button onClick={onClose}>Close</button>
        </div>

        <div style={{ marginTop: 12 }}>
          <h3>Objective</h3>
          <p>
            Build your planet by placing Terraform orbs, then Colonize with four different types to win.
            Impacts can destabilize your opponent or protect yourself.
          </p>

          <h3>Turn Flow</h3>
          <ul>
            <li>Draw cards.</li>
            <li>Play up to 2 orbs (Terraform/Colonize) and up to 1 Impact.</li>
            <li>End Play, then Advance to resolve impacts and check for victory.</li>
          </ul>

          <h3>Orb Types (hover for tooltips)</h3>
          <ul>
            <li><b>Terraform:</b> builds your planet. You need at least 3 Terraform on a planet before Colonizing.</li>
            <li><b>Colonize:</b> place on Terraform slots. Collect 4 different types to win.</li>
            <li><b>Impact:</b> attack or disrupt. Target yourself or your opponent.</li>
          </ul>

          <h3>Core Passives</h3>
          <ul>
            <li><b>Land:</b> first Terraform each turn is free.</li>
            <li><b>Water:</b> swap two Terraform orbs once per turn.</li>
            <li><b>Ice:</b> first impact against you each turn is reduced by 1 severity.</li>
            <li><b>Lava:</b> your impacts gain +1 severity.</li>
            <li><b>Gas:</b> Shift-click a hand orb to discard+draw once per turn.</li>
          </ul>

          <h3>Recommended First Turn</h3>
          <ul>
            <li><b>Land:</b> lean into the free Terraform for quick setup.</li>
            <li><b>Water:</b> build Terraform, then align with Water Swap.</li>
            <li><b>Ice:</b> Terraform while your shield is ready.</li>
            <li><b>Lava:</b> consider early pressure with an Impact.</li>
            <li><b>Gas:</b> use your redraw to fish for key orbs.</li>
          </ul>

          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              onClick={openRulebook}
              style={{ background: "none", border: "none", padding: 0, color: "#1f5fbf", cursor: "pointer" }}
            >
              Read the full rulebook
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CoreTooltip({ title, core }: { title: string; core: Core }) {
  const info = getCoreInfo(core);
  return (
    <div style={{ marginTop: 10, padding: 10, border: "1px solid #ddd", borderRadius: 12 }}>
      <div style={{ fontWeight: 800 }}>{title} — {core}</div>
      <div style={{ marginTop: 6 }}><b>Passive:</b> {info.passive}</div>
      <div style={{ marginTop: 6 }}><b>Weakness:</b> {info.weakness}</div>
      <div style={{ marginTop: 6, color: "#666", fontSize: 13 }}><b>Style:</b> {info.style}</div>
    </div>
  );
}

function getCoreInfo(core: Core) {
  switch (core) {
    case "LAND":
      return { passive: "First Terraform each turn is free (does not consume a play).", weakness: "Terraform-destroying impacts remove +1 extra Terraform.", style: "Stable builder." };
    case "WATER":
      return { passive: "Once per turn, swap two Terraform orbs on your planet.", weakness: "Disease impacts have +1 severity.", style: "Adaptive control." };
    case "ICE":
      return { passive: "First impact against you each turn has -1 severity (min 1).", weakness: "On an Ice-core planet, placing Lava melts one Ice terraform.", style: "Defensive fortress." };
    case "LAVA":
      return { passive: "Your impacts have +1 severity (if abilities enabled).", weakness: "When unstable, you take 2 instability strikes instead of 1.", style: "Aggressive pressure." };
    case "GAS":
      return { passive: "Once per turn, Shift-click a hand orb to discard+draw.", weakness: "Cannot place Ice terraform.", style: "Wildcard hand control." };
  }
}

class GameErrorBoundary extends React.Component<
  { onReset: () => void; children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Game screen crashed.", error, info);
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div style={{ padding: 20, maxWidth: 720, margin: "40px auto", textAlign: "center" }}>
        <h2 style={{ marginTop: 0 }}>Game UI failed to render</h2>
        <p style={{ color: "rgba(237, 239, 246, 0.8)" }}>
          Something went wrong while loading the match view. You can return to setup and try again.
        </p>
        <pre style={{ whiteSpace: "pre-wrap", textAlign: "left", background: "rgba(10,14,24,0.6)", padding: 12, borderRadius: 10 }}>
          {this.state.error.message}
        </pre>
        <button onClick={this.props.onReset} style={{ marginTop: 12, padding: "8px 14px", borderRadius: 10 }}>
          Back to Setup
        </button>
      </div>
    );
  }
}
