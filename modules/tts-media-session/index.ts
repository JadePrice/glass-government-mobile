import type { EventSubscription } from "expo-modules-core";

export interface SpeakPagePayload {
  text: string;
  title: string;
  page: number;
  totalPages: number;
  rate?: number;
  voiceId?: string;
}

export interface VoiceOption {
  id: string;
  name: string;
  language: string;
}

export interface PageFinishedEvent {
  page: number;
}

export interface TtsErrorEvent {
  message: string;
}

export type TtsMediaSessionEvents = {
  onRemotePlay: () => void;
  onRemotePause: () => void;
  onRemoteNextPage: () => void;
  onRemotePrevPage: () => void;
  onPageFinished: (event: PageFinishedEvent) => void;
  /** Android: the service ended itself, because the app was swiped away while paused. */
  onStopped: () => void;
  onError: (event: TtsErrorEvent) => void;
};

export type TtsMediaSessionEventName = keyof TtsMediaSessionEvents;

interface TtsMediaSessionNativeModule {
  speakPage(payload: SpeakPagePayload): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  setRate(rate: number): Promise<void>;
  getVoices(): Promise<VoiceOption[]>;
  addListener<K extends TtsMediaSessionEventName>(
    eventName: K,
    cb: TtsMediaSessionEvents[K]
  ): EventSubscription;
}

interface ExpoSpeechModuleLike {
  speak(
    text: string,
    options?: {
      rate?: number;
      voice?: string;
      onDone?: () => void;
      onError?: (error: Error) => void;
    }
  ): void;
  pause?: () => Promise<void>;
  resume?: () => Promise<void>;
  stop: () => Promise<void>;
  getAvailableVoicesAsync?: () => Promise<
    Array<{
      identifier: string;
      name: string;
      language: string;
    }>
  >;
}

const fallbackListeners = new Map<
  TtsMediaSessionEventName,
  Set<(...args: unknown[]) => void>
>();

let fallbackRate = 1.0;

function getNativeModule(): TtsMediaSessionNativeModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require("expo-modules-core") as {
      requireOptionalNativeModule?: <T>(name: string) => T | null;
    };
    if (typeof core.requireOptionalNativeModule === "function") {
      return core.requireOptionalNativeModule<TtsMediaSessionNativeModule>("TtsMediaSession");
    }
    return null;
  } catch {
    return null;
  }
}

function getExpoSpeech(): ExpoSpeechModuleLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-speech") as ExpoSpeechModuleLike;
  } catch {
    return null;
  }
}

function emitFallback<K extends TtsMediaSessionEventName>(
  eventName: K,
  ...args: Parameters<TtsMediaSessionEvents[K]>
): void {
  const listeners = fallbackListeners.get(eventName);
  if (!listeners) return;
  for (const listener of listeners) {
    listener(...args);
  }
}

export function isNativeTtsMediaSessionAvailable(): boolean {
  return getNativeModule() != null;
}

export async function speakPage(payload: SpeakPagePayload): Promise<void> {
  const nativeModule = getNativeModule();
  if (nativeModule) {
    await nativeModule.speakPage(payload);
    return;
  }

  const speech = getExpoSpeech();
  if (!speech) {
    emitFallback("onError", {
      message: "Neither TtsMediaSession nor expo-speech is available in this runtime.",
    });
    return;
  }

  fallbackRate = payload.rate ?? fallbackRate;
  await speech.stop();
  speech.speak(payload.text, {
    rate: fallbackRate,
    voice: payload.voiceId,
    onDone: () => {
      emitFallback("onPageFinished", { page: payload.page });
    },
    onError: (err) => {
      emitFallback("onError", {
        message: err?.message ?? "Speech synthesis failed.",
      });
    },
  });
}

export async function pause(): Promise<void> {
  const nativeModule = getNativeModule();
  if (nativeModule) {
    await nativeModule.pause();
    return;
  }

  const speech = getExpoSpeech();
  if (speech?.pause) {
    await speech.pause();
  }
}

export async function resume(): Promise<void> {
  const nativeModule = getNativeModule();
  if (nativeModule) {
    await nativeModule.resume();
    return;
  }

  const speech = getExpoSpeech();
  if (speech?.resume) {
    await speech.resume();
  }
}

export async function stop(): Promise<void> {
  const nativeModule = getNativeModule();
  if (nativeModule) {
    await nativeModule.stop();
    return;
  }

  const speech = getExpoSpeech();
  if (speech) {
    await speech.stop();
  }
}

export async function setRate(rate: number): Promise<void> {
  const nativeModule = getNativeModule();
  if (nativeModule) {
    await nativeModule.setRate(rate);
    return;
  }
  fallbackRate = rate;
}

export async function getVoices(): Promise<VoiceOption[]> {
  const nativeModule = getNativeModule();
  if (nativeModule) {
    return nativeModule.getVoices();
  }

  const speech = getExpoSpeech();
  if (!speech?.getAvailableVoicesAsync) {
    return [];
  }

  const voices = await speech.getAvailableVoicesAsync();
  return voices.map((voice) => ({
    id: voice.identifier,
    name: voice.name,
    language: voice.language,
  }));
}

export function addListener<K extends TtsMediaSessionEventName>(
  eventName: K,
  cb: TtsMediaSessionEvents[K]
): EventSubscription {
  const nativeModule = getNativeModule();
  if (nativeModule) {
    return nativeModule.addListener(eventName, cb);
  }

  let bucket = fallbackListeners.get(eventName);
  if (!bucket) {
    bucket = new Set();
    fallbackListeners.set(eventName, bucket);
  }
  const fn = cb as (...args: unknown[]) => void;
  bucket.add(fn);

  return {
    remove: () => {
      bucket?.delete(fn);
    },
  };
}
